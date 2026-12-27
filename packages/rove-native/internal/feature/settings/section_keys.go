package settings

import (
	"slices"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	keymap "rove-native/internal/keys"
	"rove-native/internal/kit"
	"rove-native/internal/state"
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
		{id: "keys.prefix", label: func() string { return tf("settings.keys.prefixTitle", "prefix", "ctrl+a") }, keywords: "prefix key chord keybindings 前缀键 快捷键"},
		{id: "keys.mods", labelKey: "settings.keys.modChords", keywords: "mods chords shortcuts 模组 快捷键"},
		{id: "keys.configFile", labelKey: "settings.keys.configFile", hintKey: "settings.keys.fileNote", keywords: "keybindings yaml file config 配置文件 快捷键"},
	}
}

func editableBindings() []keymap.Binding {
	var order []string
	groups := map[string][]keymap.Binding{}
	for _, b := range keymap.DefaultBindings {
		if b.ID == "app.quit" || b.ID == "view.redraw" || (len(b.Keys) == 0 && b.PrefixKeys == nil) {
			continue
		}
		if !slices.Contains(order, b.Category) {
			order = append(order, b.Category)
		}
		groups[b.Category] = append(groups[b.Category], b)
	}
	var out []keymap.Binding
	for _, category := range order {
		out = append(out, groups[category]...)
	}
	return out
}

func keysSearchModel(m *model) []searchRow {
	var rows []searchRow
	for _, b := range editableBindings() {
		row, _ := keymap.DefaultRow(b.ID)
		chords := strings.Join(spelled(row.Keys, row.PrefixKeys, "ctrl+a"), " / ")
		rows = append(rows, searchRow{
			id:       "keys.binding:" + b.ID,
			label:    func() string { return keymapText(b.DescEN, b.DescZH) },
			hint:     func() string { return chords },
			keywords: "keybinding shortcut hotkey chord " + b.ID + " " + chords + " " + b.DescEN + " " + b.DescZH,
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
	sz := kit.Type(app)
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
			kit.Button(app, kit.ButtonProps{Key: "keys-retry", Label: tr("settings.retry"), OnClick: func() {
				k.err.Set("")
				k.loaded.Set(0)
				go k.load()
			}})
		})
	})
}

func keysBody(app *state.App, m *model, k *keysState) {
	sz := kit.Type(app)
	store := keymap.For(app)
	resolved := func(id string) keymap.Row {
		if store != nil {
			if snap := store.SnapSignal().Get(); snap != nil {
				if row, ok := snap.ByID[id]; ok {
					return row
				}
			}
		}
		row, _ := keymap.DefaultRow(id)
		return row
	}
	changed := func(id string) bool {
		return slices.ContainsFunc(k.data.Get().Rows, func(r kbRow) bool { return r.ID == id })
	}
	prefixStrokes := func() string { return strings.Join(k.data.Get().Prefix.FirstStrokes, " / ") }
	prefixChanged := func() bool { return prefixStrokes() != "ctrl+a" }

	settingGroupFoot(app, "", tr("settings.keys.editHint"),
		func() {
			m.selectRow(app, "keys.tapPresentation", "settings.keys.tapPresentation", "settings.keys.tapPresentationHint",
				"prefixTap", "local", func() []string { return []string{"local", "guide"} },
				labelOfT("settings.keys.tapPresentation_"), nil)
		},
		func() {
			settingRowBelow(app, "keys.prefix", func() string {
				return tf("settings.keys.prefixTitle", "prefix", k.prefixName())
			}, func() string {
				if prefixChanged() {
					return ""
				}
				return capitalized(tf("settings.keys.prefixHint", "prefix", k.prefixName(), "timeout", strconv.Itoa(int(k.data.Get().Prefix.TimeoutMs))))
			}, func() {
				ui.DynamicOn(prefixChanged, func(changed bool) {
					var defaults func() string
					if changed {
						defaults = func() string { return "ctrl+a" }
					}
					bindingNote(app, k, prefixKeyID, defaults)
				})
			}, func() {
				ui.DynamicOn(prefixStrokes, func(string) {
					bindingCaps(app, k, capsSpec{
						id: prefixKeyID, name: tr("settings.keys.prefixKey"),
						direct: k.data.Peek().Prefix.FirstStrokes, changed: prefixChanged(),
					})
				})
			})
		},
	)

	ui.DynamicOn(func() string { return strings.Join(k.data.Get().Warnings, "\x00") }, func(key string) {
		if key == "" {
			return
		}
		var rows []func()
		for _, warning := range k.data.Peek().Warnings {
			rows = append(rows, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(12, 16)).Children(func() {
					ui.Text(warning).Style(
						s.FontSize(sz.Body), s.Grow(1), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
					)
				})
			})
		}
		settingGroup(app, "settings.keys.warnings", rows...)
	})

	var groups [][]keymap.Binding
	for _, b := range editableBindings() {
		if n := len(groups); n > 0 && groups[n-1][0].Category == b.Category {
			groups[n-1] = append(groups[n-1], b)
		} else {
			groups = append(groups, []keymap.Binding{b})
		}
	}
	for _, group := range groups {
		var rows []func()
		for _, b := range group {
			name := func() string { return keymapText(b.DescEN, b.DescZH) }
			rows = append(rows, func() {
				settingRowBelow(app, "keys.binding:"+b.ID, name, nil, func() {
					ui.DynamicOn(func() bool { return changed(b.ID) }, func(mine bool) {
						var defaults func() string
						if mine {
							defaults = func() string {
								row, _ := keymap.DefaultRow(b.ID)
								return strings.Join(spelled(row.Keys, row.PrefixKeys, k.prefixName()), " / ")
							}
						}
						bindingNote(app, k, b.ID, defaults)
					})
				}, func() {
					ui.DynamicOn(func() string {
						row := resolved(b.ID)
						return strings.Join(row.Keys, " ") + "|" + strings.Join(row.PrefixKeys, " ") + "|" + strconv.FormatBool(changed(b.ID))
					}, func(string) {
						row := resolved(b.ID)
						bindingCaps(app, k, capsSpec{
							id: b.ID, name: name, direct: row.Keys, prefix: row.PrefixKeys, changed: changed(b.ID),
						})
					})
				})
			})
		}
		names := keymap.CategoryNames[group[0].Category]
		settingCard(app, func() string { return keymapText(names[0], names[1]) }, nil, rows...)
	}

	ui.DynamicOn(func() string {
		var parts []string
		for _, mod := range k.data.Get().Mods {
			parts = append(parts, mod.Chord+" "+mod.Kind+":"+mod.Target)
		}
		return strings.Join(parts, "\x00")
	}, func(key string) {
		if key == "" {
			return
		}
		var rows []func()
		for _, mod := range k.data.Peek().Mods {
			rows = append(rows, func() {
				settingRow(app, "keys.mod:"+mod.Chord, func() string { return mod.Chord },
					func() string { return mod.Kind + ":" + mod.Target }, nil)
			})
		}
		modGroup := settingGroup(app, "settings.keys.modChords", rows...)
		registerRowRef(app, "keys.mods", &modGroup)
	})

	configGroup := settingGroupFoot(app, "settings.keys.configFile", tr("settings.keys.fileNote"), func() {
		settingRow(app, "keys.configPath", func() string { return k.data.Get().Path }, func() string {
			hint := tr("settings.keys.agentHint")()
			if k.askFailed.Get() {
				hint = tr("settings.keys.agentFailed")()
			}
			if !k.data.Get().Exists {
				return tr("settings.keys.notCreated")() + "\n" + hint
			}
			return hint
		}, func() {
			kit.Button(app, kit.ButtonProps{Key: "keys-agent", Label: tr("settings.keys.agent"), OnClick: func() {
				k.askFailed.Set(false)
				prompt := tfp("settings.keys.agentPrompt", "path", k.data.Peek().Path)
				openAgentSessionThen(app, prompt, func(error) { k.askFailed.Set(true) })
			}})
		})
	})
	registerRowRef(app, "keys.configFile", &configGroup)
}

func capitalized(v string) string {
	r, n := utf8.DecodeRuneInString(v)
	return string(unicode.ToUpper(r)) + v[n:]
}
