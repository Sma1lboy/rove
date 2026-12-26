package settings

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	keymap "rove-native/internal/keys"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:          "keys",
		icon:        "keyboard",
		view:        keysView,
		search:      keysSearch,
		searchModel: keysSearchModel,
	})
}

func keysSearch() []searchRow {
	return []searchRow{
		{id: "keys.tapPresentation", labelKey: "settings.keys.tapPresentation", hintKey: "settings.keys.tapPresentationHint", keywords: "prefix tap keybindings 前缀 快捷键"},
		{id: "keys.prefix", labelKey: "settings.keys.prefixTitle", hintKey: "settings.keys.prefixHint", keywords: "prefix key chord keybindings 前缀键 快捷键"},
		{id: "keys.overrides", labelKey: "settings.keys.overrides", keywords: "keybindings shortcuts chords rebind 快捷键 按键"},
		{id: "keys.mods", labelKey: "settings.keys.modChords", keywords: "mods chords shortcuts 模组 快捷键"},
		{id: "keys.configFile", labelKey: "settings.keys.configFile", hintKey: "settings.keys.note", keywords: "keybindings yaml file config 配置文件 快捷键"},
	}
}

func keysSearchModel(m *model) []searchRow {
	rows := make([]searchRow, 0, len(keymap.DefaultBindings))
	for _, binding := range keymap.DefaultBindings {
		if binding.ID == "app.quit" || binding.ID == "view.redraw" {
			continue
		}
		if len(binding.Keys) == 0 && len(binding.PrefixKeys) == 0 {
			continue
		}
		b := binding
		rows = append(rows, searchRow{
			id:       "keys.binding:" + b.ID,
			label:    func() string { return keymapText(b.DescEN, b.DescZH) },
			hint:     func() string { return bindingKeysText(b.Keys, b.PrefixKeys) },
			keywords: "keybinding shortcut hotkey chord " + b.ID + " " + strings.Join(b.Keys, " ") + " " + strings.Join(b.PrefixKeys, " ") + " " + b.DescEN + " " + b.DescZH,
		})
	}
	return rows
}

func keymapText(en, zh string) string {
	if i18n.LocalePeek() == "zh" && zh != "" {
		return zh
	}
	if en != "" {
		return en
	}
	return zh
}

func bindingKeysText(keys, prefixKeys []string) string {
	parts := make([]string, 0, 2)
	if len(keys) > 0 {
		parts = append(parts, strings.Join(keys, " / "))
	}
	if len(prefixKeys) > 0 {
		parts = append(parts, i18n.T("settings.keys.prefix")+": "+strings.Join(prefixKeys, " / "))
	}
	return strings.Join(parts, " · ")
}

func keysView(app *state.App, m *model) {
	k := keysFor(m)
	if c := ui.Current(); c != nil {
		k.ctx = c
	}
	k.ensure()
	ui.Show(func() bool { return k.loaded.Get() == 1 }, func() {
		keysBody(app, m, k)
	}, func() {
		keysStatus(app, k)
	})
}

func keysStatus(app *state.App, k *keysState) {
	sz := typeScale(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
		ui.Show(func() bool { return k.loaded.Get() == 0 }, func() {
			ui.Text(tr("settings.loading")).Style(
				s.FontSize(sz.Body),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			ui.Text(func() string { return tf("settings.keys.loadFailed", "error", k.err.Get()) }).Style(
				s.FontSize(sz.Body), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			settingButton(app, "keys-retry", tr("settings.retry"), false, nil, func() {
				k.err.Set("")
				k.loaded.Set(0)
				go k.load()
			})
		})
	})
}

func keysBody(app *state.App, m *model, k *keysState) {
	sz := typeScale(app)
	keysRecordDialog(app, k)
	data := func() kbData { return k.data.Get() }
	prefixName := func() string {
		if key := data().Prefix.keyText(); key != "" {
			return key
		}
		return i18n.T("settings.keys.prefixDisabled")
	}
	settingGroup(app, "",
		func() {
			m.selectRow(app, "keys.tapPresentation", "settings.keys.tapPresentation", "settings.keys.tapPresentationHint",
				"prefixTap", "local", func() []string { return []string{"local", "guide"} },
				labelOfT("settings.keys.tapPresentation_"), nil)
		},
		func() {
			settingRow(app, "keys.prefix", func() string {
				return tf("settings.keys.prefixTitle", "prefix", prefixName())
			}, func() string {
				return tf("settings.keys.prefixHint", "prefix", prefixName(), "timeout", strconv.Itoa(int(data().Prefix.TimeoutMs)))
			}, func() {
				ui.DynamicOn(func() string {
					d := data()
					return d.Prefix.keyText() + "|" + strings.Join(d.Prefix.FirstStrokes, "|")
				}, func(string) {
					strokes := k.data.Peek().Prefix.FirstStrokes
					if len(strokes) == 0 {
						chordChip(app, "keys-prefix-record", tr("settings.keys.unbound"), nil, false, func() {
							k.startRecord("prefix.key", "direct")
						})
					}
					for _, stroke := range strokes {
						st := stroke
						chordChip(app, "keys-prefix:"+st, nil, func() string { return st }, false, func() {
							k.startRecord("prefix.key", "direct")
						})
					}
					if changed := len(strokes) != 1 || strokes[0] != "ctrl+a"; changed {
						settingButton(app, "keys-prefix-reset", tr("settings.keys.resetBinding"), false, nil, func() {
							k.saveReset("prefix.key")
						})
					}
				})
			})
		},
	)

	ui.DynamicOn(func() string { return strings.Join(data().Warnings, "\x00") }, func(key string) {
		if key == "" {
			return
		}
		warnings := k.data.Peek().Warnings
		rows := make([]func(), 0, len(warnings))
		for _, w := range warnings {
			warning := w
			rows = append(rows, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14), s.Gap(8), s.Align(s.Start)).Children(func() {
					navIcon("alert-triangle").Style(
						s.Width(14), s.Height(14), s.Shrink(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
					)
					ui.Text(func() string { return warning }).Style(
						s.FontSize(sz.Meta), s.Grow(1), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
					)
				})
			})
		}
		settingGroup(app, "settings.keys.warnings", rows...)
	})

	type bindingGroup struct {
		category string
		rows     []keymap.Binding
	}
	var groups []bindingGroup
	for _, binding := range keymap.DefaultBindings {
		if binding.ID == "app.quit" || binding.ID == "view.redraw" {
			continue
		}
		if len(binding.Keys) == 0 && len(binding.PrefixKeys) == 0 {
			continue
		}
		if len(groups) == 0 || groups[len(groups)-1].category != binding.Category {
			groups = append(groups, bindingGroup{category: binding.Category})
		}
		groups[len(groups)-1].rows = append(groups[len(groups)-1].rows, binding)
	}
	for _, group := range groups {
		g := group
		settingGroupTitle(app, func() string {
			names := keymap.CategoryNames[g.category]
			return keymapText(names[0], names[1])
		}, func() {
			for i, binding := range g.rows {
				b := binding
				isFirst := i == 0
				withDivider(app, func() bool { return isFirst }, func() { keysBindingRow(app, k, b) })
			}
		})
	}

	ui.DynamicOn(func() string {
		var parts []string
		for _, mod := range data().Mods {
			parts = append(parts, mod.Chord+" "+mod.Kind+":"+mod.Target)
		}
		return strings.Join(parts, "\x00")
	}, func(key string) {
		if key == "" {
			return
		}
		mods := k.data.Peek().Mods
		rows := make([]func(), 0, len(mods))
		for _, mod := range mods {
			item := mod
			rows = append(rows, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14), s.Gap(12), s.Align(s.Center)).Children(func() {
					ui.Text(func() string { return item.Chord }).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
					ui.Text(func() string { return item.Kind + ":" + item.Target }).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Grow(1), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			})
		}
		modGroup := settingGroup(app, "settings.keys.modChords", rows...)
		registerRowRef(app, "keys.mods", &modGroup)
	})

	settingGroupFoot(app, "settings.keys.configFile", tr("settings.keys.note"), func() {
		configRow := settingRow(app, "keys.configPath", tr("settings.keys.file"),
			func() string { return k.data.Get().Path }, func() {
				ui.Show(func() bool { return !k.data.Get().Exists }, func() {
					settingButton(app, "keys-create-file", tr("settings.keys.createFile"), true,
						func() bool { return k.data.Get().Exists }, func() { k.createFile() })
				}, func() {})
			})
		registerRowRef(app, "keys.configFile", &configRow)
	})
}

func keysBindingRow(app *state.App, k *keysState, binding keymap.Binding) {
	findOverride := func() (kbRow, bool) {
		for _, row := range k.data.Peek().Rows {
			if row.ID == binding.ID {
				return row, true
			}
		}
		return kbRow{}, false
	}
	prefixName := func() string {
		if key := k.data.Get().Prefix.keyText(); key != "" {
			return key
		}
		return i18n.T("settings.keys.prefixDisabled")
	}
	settingRow(app, "keys.binding:"+binding.ID, func() string {
		return keymapText(binding.DescEN, binding.DescZH)
	}, func() string {
		return tf("settings.keys.defaultKeys", "keys", bindingKeysText(binding.Keys, binding.PrefixKeys))
	}, func() {
		ui.Dynamic(func() {
			override, changed := findOverride()
			direct := binding.Keys
			prefixKeys := binding.PrefixKeys
			if changed {
				direct = override.Keys
				prefixKeys = override.PrefixKeys
			}
			ui.Row().Style(s.Align(s.Center), s.Gap(6)).Children(func() {
				ui.Row().Style(s.Width(150), s.Align(s.Center), s.Justify(s.End), s.Gap(2)).Children(func() {
					if len(direct) > 0 {
						keys := direct
						chordChip(app, "keys-record:"+binding.ID+":direct", func() string { return i18n.T("settings.keys.direct") },
							func() string { return strings.Join(keys, " / ") }, false, func() {
								k.startRecord(binding.ID, "direct")
							})
						if changed {
							keyClearButton(app, "keys-clear:"+binding.ID+":direct",
								func() string { return i18n.T("settings.keys.removeBinding") },
								func() { k.save(binding.ID, "direct", []string{}) })
						}
					} else {
						chordChip(app, "keys-record:"+binding.ID+":direct", tr("settings.keys.unbound"), nil, false, func() {
							k.startRecord(binding.ID, "direct")
						})
					}
				})
				ui.Row().Style(s.Width(150), s.Align(s.Center), s.Justify(s.End), s.Gap(2)).Children(func() {
					if len(prefixKeys) > 0 {
						keys := prefixKeys
						chordChip(app, "keys-record:"+binding.ID+":prefix", func() string { return i18n.T("settings.keys.prefix") },
							func() string {
								named := make([]string, 0, len(keys))
								for _, stroke := range keys {
									named = append(named, prefixName()+" "+stroke)
								}
								return strings.Join(named, " / ")
							}, false, func() {
								k.startRecord(binding.ID, "prefix")
							})
						if changed {
							keyClearButton(app, "keys-clear:"+binding.ID+":prefix",
								func() string { return i18n.T("settings.keys.removeBinding") },
								func() { k.save(binding.ID, "prefix", []string{}) })
						}
					} else {
						chordChip(app, "keys-record:"+binding.ID+":prefix", tr("settings.keys.prefix"), nil, false, func() {
							k.startRecord(binding.ID, "prefix")
						})
					}
				})
				if changed {
					settingButton(app, "keys-reset:"+binding.ID, tr("settings.keys.resetBinding"), false, nil, func() {
						k.saveReset(binding.ID)
					})
				}
			})
		})
	})
}

func keysOverrideRowLegacy(app *state.App, k *keysState, row kbRow) {
	prefixName := func() string {
		if key := k.data.Get().Prefix.keyText(); key != "" {
			return key
		}
		return i18n.T("settings.keys.prefixDisabled")
	}
	settingRow(app, "keys.binding:"+row.ID, func() string { return row.ID }, func() string {
		d := k.data.Get()
		var mine *kbRow
		for i := range d.Rows {
			if d.Rows[i].ID == row.ID {
				mine = &d.Rows[i]
				break
			}
		}
		if mine == nil {
			return ""
		}
		var bits []string
		if len(mine.Keys) > 0 {
			bits = append(bits, i18n.T("settings.keys.direct")+": "+strings.Join(mine.Keys, " / "))
		}
		if len(mine.PrefixKeys) > 0 {
			named := make([]string, 0, len(mine.PrefixKeys))
			for _, stroke := range mine.PrefixKeys {
				named = append(named, prefixName()+" "+stroke)
			}
			bits = append(bits, i18n.T("settings.keys.prefix")+": "+strings.Join(named, " / "))
		}
		return strings.Join(bits, " · ")
	}, func() {
		ui.Row().Style(s.Align(s.Center), s.Gap(6)).Children(func() {
			ui.Row().Style(s.Width(150), s.Align(s.Center), s.Justify(s.End), s.Gap(2)).Children(func() {
				if len(row.Keys) > 0 {
					keys := row.Keys
					chordChip(app, "keys-record:"+row.ID+":direct", func() string { return i18n.T("settings.keys.direct") },
						func() string { return strings.Join(keys, " / ") }, false, func() {
							k.startRecord(row.ID, "direct")
						})
					keyClearButton(app, "keys-clear:"+row.ID+":direct",
						func() string { return i18n.T("settings.keys.removeBinding") },
						func() { k.save(row.ID, "direct", []string{}) })
				} else {
					chordChip(app, "keys-record:"+row.ID+":direct", tr("settings.keys.unbound"), nil, false, func() {
						k.startRecord(row.ID, "direct")
					})
				}
			})
			ui.Row().Style(s.Width(150), s.Align(s.Center), s.Justify(s.End), s.Gap(2)).Children(func() {
				if len(row.PrefixKeys) > 0 {
					keys := row.PrefixKeys
					chordChip(app, "keys-record:"+row.ID+":prefix", func() string { return i18n.T("settings.keys.prefix") },
						func() string { return strings.Join(keys, " / ") }, false, func() {
							k.startRecord(row.ID, "prefix")
						})
					keyClearButton(app, "keys-clear:"+row.ID+":prefix",
						func() string { return i18n.T("settings.keys.removeBinding") },
						func() { k.save(row.ID, "prefix", []string{}) })
				} else {
					chordChip(app, "keys-record:"+row.ID+":prefix", tr("settings.keys.prefix"), nil, false, func() {
						k.startRecord(row.ID, "prefix")
					})
				}
			})
			settingButton(app, "keys-reset:"+row.ID, tr("settings.keys.resetBinding"), false, nil, func() {
				k.saveReset(row.ID)
			})
		})
	})
}

func chordChip(app *state.App, key string, lead func() string, chord func() string, active bool, onClick func()) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	label := func() string {
		if lead != nil && chord != nil {
			return lead() + " " + chord()
		}
		if chord != nil {
			return chord()
		}
		if lead != nil {
			return lead()
		}
		return ""
	}
	ui.Row().Style(
		s.Height(26), s.MinWidth(0), s.MaxWidth(150), s.Padding(0, 8), s.Radius(5), s.Gap(4), s.Align(s.Center),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if active || hovered.Get() {
				return p.LineActive
			}
			return p.Line
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		if lead != nil {
			ui.Text(lead).Style(
				s.FontSize(sz.Meta), s.Shrink(0),
				s.TextColor(func() s.Color {
					if chord == nil {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
		}
		if chord != nil {
			ui.Text(chord).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true), s.Grow(1),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
	})
}

func keyClearButton(app *state.App, key string, label func() string, onClick func()) {
	hovered := ui.NewSignal(false)
	ui.Box().Style(
		s.Width(26), s.Height(26), s.Radius(5), s.BorderWidth(1), s.Shrink(0),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		navIcon("close").Style(
			s.Width(12), s.Height(12),
			s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	})
}

func keysRecordDialog(app *state.App, k *keysState) {
	sz := typeScale(app)
	ui.Dialog(k.recordOpen, func(panel ui.Element) {
		panel.Style(
			s.Width(400), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Focusable().AutoFocus().OnKey(func(ev ui.KeyEvent) bool {
			if ev.Key == ui.KeyEscape && ev.Mods == 0 {
				k.recordOpen.Set(false)
				return true
			}
			chord, ok := chordOfKeyEvent(ev)
			if !ok {
				return true
			}
			if ev.Mods&ui.Shift != 0 && ev.Mods&^(ui.Shift) != 0 && len(chordKeyName(ev.Key)) == 1 {
				k.recordErr.Set(tf("settings.keys.recordInvalid", "reason", chord))
				return true
			}
			id := k.recordID.Peek()
			mode := k.recordMode.Peek()
			k.recordOpen.Set(false)
			k.save(id, mode, []string{chord})
			return true
		})
		ui.Text(tr("settings.keys.recordTitle")).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Text(func() string {
			mode := k.recordMode.Get()
			label := i18n.T("settings.keys.direct")
			if mode == "prefix" {
				label = i18n.T("settings.keys.prefix")
			}
			return k.recordID.Get() + " · " + label
		}).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Mono),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(tr("settings.keys.recordWaiting")).Style(
			s.FontSize(sz.Body), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Show(func() bool { return k.recordErr.Get() != "" }, func() {
			ui.Text(func() string { return k.recordErr.Get() }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}, func() {})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End)).Children(func() {
			settingButton(app, "keys-record-cancel", tr("settings.cancel"), false, nil, func() {
				k.recordOpen.Set(false)
			})
		})
	})
}

func chordKeyName(key ui.Key) string {
	switch key {
	case ui.KeyA:
		return "a"
	case ui.KeyB:
		return "b"
	case ui.KeyC:
		return "c"
	case ui.KeyD:
		return "d"
	case ui.KeyE:
		return "e"
	case ui.KeyF:
		return "f"
	case ui.KeyG:
		return "g"
	case ui.KeyH:
		return "h"
	case ui.KeyI:
		return "i"
	case ui.KeyJ:
		return "j"
	case ui.KeyK:
		return "k"
	case ui.KeyL:
		return "l"
	case ui.KeyM:
		return "m"
	case ui.KeyN:
		return "n"
	case ui.KeyO:
		return "o"
	case ui.KeyP:
		return "p"
	case ui.KeyQ:
		return "q"
	case ui.KeyR:
		return "r"
	case ui.KeyS:
		return "s"
	case ui.KeyT:
		return "t"
	case ui.KeyU:
		return "u"
	case ui.KeyV:
		return "v"
	case ui.KeyW:
		return "w"
	case ui.KeyX:
		return "x"
	case ui.KeyY:
		return "y"
	case ui.KeyZ:
		return "z"
	case ui.Key0:
		return "0"
	case ui.Key1:
		return "1"
	case ui.Key2:
		return "2"
	case ui.Key3:
		return "3"
	case ui.Key4:
		return "4"
	case ui.Key5:
		return "5"
	case ui.Key6:
		return "6"
	case ui.Key7:
		return "7"
	case ui.Key8:
		return "8"
	case ui.Key9:
		return "9"
	case ui.KeyMinus:
		return "-"
	case ui.KeyEqual:
		return "="
	case ui.KeyComma:
		return ","
	case ui.KeyPeriod:
		return "."
	case ui.KeySlash:
		return "/"
	case ui.KeySemicolon:
		return ";"
	case ui.KeyQuote:
		return "'"
	case ui.KeyBracketLeft:
		return "["
	case ui.KeyBracketRight:
		return "]"
	case ui.KeyBackslash:
		return "\\"
	case ui.KeyBackquote:
		return "`"
	case ui.KeySpace:
		return "space"
	case ui.KeyEnter:
		return "enter"
	case ui.KeyEscape:
		return "escape"
	case ui.KeyTab:
		return "tab"
	case ui.KeyBackspace:
		return "backspace"
	case ui.KeyDelete:
		return "delete"
	case ui.KeyInsert:
		return "insert"
	case ui.KeyHome:
		return "home"
	case ui.KeyEnd:
		return "end"
	case ui.KeyPageUp:
		return "pageup"
	case ui.KeyPageDown:
		return "pagedown"
	case ui.KeyLeft:
		return "left"
	case ui.KeyRight:
		return "right"
	case ui.KeyUp:
		return "up"
	case ui.KeyDown:
		return "down"
	case ui.KeyF1:
		return "f1"
	case ui.KeyF2:
		return "f2"
	case ui.KeyF3:
		return "f3"
	case ui.KeyF4:
		return "f4"
	case ui.KeyF5:
		return "f5"
	case ui.KeyF6:
		return "f6"
	case ui.KeyF7:
		return "f7"
	case ui.KeyF8:
		return "f8"
	case ui.KeyF9:
		return "f9"
	case ui.KeyF10:
		return "f10"
	case ui.KeyF11:
		return "f11"
	case ui.KeyF12:
		return "f12"
	}
	return ""
}

func chordOfKeyEvent(ev ui.KeyEvent) (string, bool) {
	name := chordKeyName(ev.Key)
	if name == "" {
		return "", false
	}
	var mods []string
	if ev.Mods&ui.Ctrl != 0 {
		mods = append(mods, "ctrl")
	}
	if ev.Mods&ui.Super != 0 {
		mods = append(mods, "cmd")
	}
	if ev.Mods&ui.Alt != 0 {
		mods = append(mods, "alt")
	}
	if ev.Mods&ui.Shift != 0 {
		mods = append(mods, "shift")
	}
	if len(mods) == 0 {
		return name, true
	}
	return strings.Join(append(mods, name), "+"), true
}
