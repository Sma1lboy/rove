package settings

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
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
		{id: "appearance.workingBorder", labelKey: "settings.appearance.workingBorder", keywords: "working border flow still animation 运行中 边框 动画 流动"},
		{id: "appearance.splitStyle", labelKey: "settings.appearance.splitStyle", keywords: "split panes box line rail rule 分屏 面板"},
		{id: "appearance.railFold", labelKey: "settings.appearance.railFold", hintKey: "settings.appearance.railFoldHint", keywords: "rail fold collapse glyphs initials hairline 折叠 会话栏"},
		{id: "appearance.settingsStyle", labelKey: "settings.appearance.settingsStyle", keywords: "settings window page 设置 打开方式 浮窗 整页"},
		{id: "appearance.railGroup", labelKey: "settings.appearance.railGroup", keywords: "session list group sort 会话列表 排序 分组"},
		{id: "appearance.railFoldShowsActive", labelKey: "settings.appearance.railFoldShowsActive", hintKey: "settings.appearance.railFoldShowsActiveNote", keywords: "collapsed active sessions 折叠 活动会话"},
		{id: "appearance.statusMark", labelKey: "settings.appearance.statusMark", keywords: "status mark engine dots 会话状态 点阵"},
		{id: "appearance.statusGlyph", labelKey: "settings.appearance.statusGlyph", keywords: "status shape glyph dots moon 状态样式 月亮"},
		{id: "appearance.sessionWave", labelKey: "settings.appearance.sessionWave", keywords: "new session wave 新会话 波纹"},
	}
}

func appearanceView(app *state.App, m *model) {
	sz := typeScale(app)
	editing := ui.NewSignal("")
	slotOf := func() string {
		mode := m.current().str("themeMode", "auto")
		if mode == "light" || mode == "dark" {
			return mode
		}
		if e := editing.Get(); e == "light" || e == "dark" {
			return e
		}
		if app.Palette.Get().Dark {
			return "dark"
		}
		return "light"
	}
	prefOf := func(slot string) string {
		if slot == "light" {
			return "themeLight"
		}
		return "themeDark"
	}
	settingGroup(app, "",
		func() {
			m.selectRow(app, "appearance.themeMode", "settings.appearance.themeMode", "", "themeMode", "auto",
				func() []string { return []string{"auto", "dark", "light"} },
				labelOfT("settings.appearance.mode_"), nil)
		},
		func() {
			settingStackRow(app, "appearance.theme", tr("settings.appearance.theme"),
				tr("settings.appearance.themePreviewHint"), func() {
					ui.Show(func() bool { return m.current().str("themeMode", "auto") == "auto" }, func() {
						ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
							slotButton(app, "appearance-slot:light", "light", editing, slotOf)
							slotButton(app, "appearance-slot:dark", "dark", editing, slotOf)
						})
					}, func() {})
					ui.DynamicOn(slotOf, func(slot string) {
						prefKey := prefOf(slot)
						themes := func() []bridge.ThemeEntry {
							var out []bridge.ThemeEntry
							for _, t := range m.current().themes {
								if t.Mode == "" || t.Mode == slot {
									out = append(out, t)
								}
							}
							return out
						}
						ui.Show(func() bool { return len(themes()) == 0 }, func() {
							ui.Text(tr("settings.appearance.themeEmpty")).Style(
								s.FontSize(sz.Meta),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						}, func() {
							ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8)).Children(func() {
								ui.For(themes, func(t bridge.ThemeEntry) string { return t.Name }, func(t bridge.ThemeEntry) {
									themeCard(app, m, slot, prefKey, t)
								})
							})
						})
					})
					themeGalleryActions(app, sz)
				})
		},
	)

	settingGroup(app, "settings.appearance.groupFonts",
		func() {
			m.textRow(app, "appearance.monoFont", "settings.appearance.monoFont", "settings.appearance.monoFontNote",
				"monoFont", func() string { return i18n.T("settings.appearance.monoFontPlaceholder") }, true)
			fontSampleRow(app, "settings.appearance.monoFontSample", theme.MonoFont)
		},
		func() {
			m.numberRow(app, "appearance.termFontSize", "settings.appearance.termFontSize", "settings.appearance.termFontSizeNote",
				"termFontSize", 15, 9, 32, 1)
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
			m.textRow(app, "appearance.uiFont", "settings.appearance.uiFont", "settings.appearance.uiFontNote",
				"uiFont", func() string { return i18n.T("settings.appearance.uiFontPlaceholder") }, true)
			fontSampleRow(app, "settings.appearance.uiFontSample", theme.SansFont)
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
				labelOfT("settings.appearance.runningTitle_"), nil)
		},
		func() {
			m.selectRow(app, "appearance.workingBorder", "settings.appearance.workingBorder", "", "workingBorder", "flow",
				func() []string { return []string{"flow", "still"} },
				labelOfT("settings.appearance.workingBorder_"), nil)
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
		func() {
			m.selectRow(app, "appearance.statusMark", "settings.appearance.statusMark", "", "statusMark", "both",
				func() []string { return []string{"engine", "both", "dots"} },
				labelOfT("settings.appearance.statusMark_"), nil)
			statusMarkSampleRow(app)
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

func themeGalleryActions(app *state.App, sz theme.TypeScale) {
	browse := tr("settings.appearance.themeBrowse")
	ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
		ui.Row().Style(s.Cursor(s.CursorPointer), s.Padding(0, 2), s.Radius(4)).
			OnClick(func() {
				if c := ui.Current(); c != nil {
					c.OpenURL("https://rove.run/themes")
				}
			}).Key("appearance-theme-browse").Role(ui.RoleButton).Label(browse).Children(func() {
			ui.Text(browse).Style(
				s.FontSize(sz.Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		})
		settingButton(app, "appearance-theme-agent", tr("settings.appearance.themeAgent"), false, nil, func() {
			openAgentSession(app, "")
		})
		ui.Text(tr("settings.appearance.themeAgentHint")).Style(
			s.FontSize(sz.Meta),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func fontSampleRow(app *state.App, key, font string) {
	ui.Row().Style(s.Padding(0, 14, 10, 14)).Children(func() {
		ui.Text(tr(key)).Style(
			s.Font(font), s.FontSize(typeScale(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func statusMarkSampleRow(app *state.App) {
	sz := typeScale(app)
	labels := []string{
		"settings.appearance.previewWorking",
		"settings.appearance.previewDone",
		"settings.appearance.previewIdle",
		"settings.appearance.previewWaiting",
		"settings.appearance.previewPaused",
		"settings.appearance.previewBroken",
	}
	ui.Row().Style(s.Width(s.Fill), s.Padding(2, 14, 10, 14), s.Wrap(true), s.Gap(10), s.Align(s.Center)).Children(func() {
		for i, label := range labels {
			l := label
			tone := i % 3
			ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Width(6), s.Height(6), s.Radius(3),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						switch tone {
						case 0:
							return p.Success
						case 1:
							return p.Warning
						default:
							return p.Subtle
						}
					}),
				)
				ui.Text(tr(l)).Style(
					s.FontSize(sz.Meta), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		}
	})
}

func slotButton(app *state.App, key, slot string, editing *ui.Signal[string], slotOf func() string) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	active := func() bool { return slotOf() == slot }
	labelKey := "settings.appearance.themeSlotLight"
	if slot == "dark" {
		labelKey = "settings.appearance.themeSlotDark"
	}
	ui.Row().Style(
		s.Height(26), s.Padding(0, 10), s.Radius(6), s.Gap(6), s.Align(s.Center),
		s.Cursor(s.CursorPointer),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active() {
				return p.Accent
			}
			return p.Line
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active() {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
	).OnHover(hovered.Set).OnClick(func() { editing.Set(slot) }).Key(key).
		Role(ui.RoleButton).Label(tr(labelKey)).Children(func() {
		ui.Text(tr(labelKey)).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active() {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
}

func slotColor(slots map[string]string, key string, fallback s.Color) s.Color {
	if raw := slots[key]; raw != "" {
		if c, err := s.ParseHex(raw); err == nil {
			return c
		}
	}
	return fallback
}

func themeCard(app *state.App, m *model, slot, prefKey string, t bridge.ThemeEntry) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	active := func() bool { return m.current().str(prefKey, "claude") == t.Name }
	slots := t.Dark
	if slot == "light" {
		slots = t.Light
	}
	pal := app.Palette.Peek()
	panelC := slotColor(slots, "backgroundPanel", pal.Surface)
	inkC := slotColor(slots, "text", pal.Ink)
	primaryC := slotColor(slots, "primary", pal.Accent)
	paperC := slotColor(slots, "background", pal.Paper)
	borderC := slotColor(slots, "border", pal.Line)
	ui.Column().Style(
		s.Width(124), s.Padding(8), s.Gap(6), s.Radius(8),
		s.Cursor(s.CursorPointer),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active() {
				return p.Accent
			}
			return p.Line
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active() {
				return p.Menu
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
	).OnHover(hovered.Set).OnClick(func() { m.setPref(prefKey, t.Name) }).
		Key("setting-theme:" + slot + ":" + t.Name).Role(ui.RoleButton).Label(func() string { return t.Name }).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(34), s.Radius(5),
			s.BorderWidth(1), s.BorderColor(borderC),
			s.Overflow(s.Clip),
		).Children(func() {
			ui.Box().Style(s.Width(52), s.Height(s.Fill), s.Background(panelC))
			ui.Column().Style(s.Grow(1), s.Height(s.Fill), s.Padding(5, 6), s.Gap(3), s.Background(paperC)).Children(func() {
				ui.Box().Style(s.Width(24), s.Height(4), s.Radius(2), s.Background(primaryC))
				ui.Box().Style(s.Width(36), s.Height(4), s.Radius(2), s.Background(inkC))
			})
		})
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(4)).Children(func() {
			ui.Text(t.Name).Style(
				s.FontSize(sz.Meta), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Show(active, func() {
				icons.Icon("check").Style(
					s.Width(12), s.Height(12), s.Shrink(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			}, func() {})
		})
	})
}
