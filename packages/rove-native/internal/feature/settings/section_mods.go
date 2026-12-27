package settings

import (
	"context"
	"regexp"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/mods"
	"rove-native/internal/state"
)

func init() {
	registerSection(sectionDef{
		id:     "mods",
		icon:   "puzzle",
		view:   modsView,
		search: modsSearch,
	})
}

func modsSearch() []searchRow {
	return []searchRow{
		{id: "mods.installed", labelKey: "settings.mods.installed", keywords: "mods plugins installed 模组 插件"},
		{id: "mods.builtin", labelKey: "settings.mods.builtin", keywords: "builtin mods kanban issues 内置 模组"},
		{id: "mods.market", labelKey: "settings.mods.market", keywords: "market marketplace mods plugins github 模组 市场 安装"},
		{id: "mods.install", labelKey: "settings.mods.install", keywords: "install mod github 安装 模组"},
	}
}

type modRow struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	Description     string `json:"description"`
	Icon            string `json:"icon"`
	Version         string `json:"version"`
	Enabled         bool   `json:"enabled"`
	Linked          bool   `json:"linked"`
	PlatformOK      bool   `json:"platformOk"`
	UpdateAvailable bool   `json:"updateAvailable"`
}

type pluginsReply struct {
	Plugins []modRow `json:"plugins"`
}

type builtinMod struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Installed   bool   `json:"installed"`
}

type builtinsReply struct {
	Mods []builtinMod `json:"mods"`
}

type marketEntry struct {
	Ref        string `json:"ref"`
	Desc       string `json:"desc"`
	Stars      *int   `json:"stars"`
	FirstParty bool   `json:"firstParty"`
	Installed  bool   `json:"installed"`
}

type marketReply struct {
	Offline bool          `json:"offline"`
	Entries []marketEntry `json:"entries"`
}

type modsState struct {
	ctx          *ui.Context
	plugins      *loader[pluginsReply]
	builtins     *loader[builtinsReply]
	market       *loader[marketReply]
	installSpec  *ui.Signal[string]
	busy         *ui.Signal[bool]
	err          *ui.Signal[string]
	removeOpen   *ui.Signal[bool]
	removeID     *ui.Signal[string]
	removeName   *ui.Signal[string]
	removeLinked *ui.Signal[bool]
	installOpen  *ui.Signal[bool]
}

var modSpecRe = regexp.MustCompile(`^[A-Za-z0-9][\w.-]*/[\w.-]+(/[\w.-]+)*$`)

func modsFor(m *model) *modsState {
	return m.stateOf("mods", func() any {
		app := m.app
		return &modsState{
			plugins:      newLoader[pluginsReply](app, "plugins.list", nil),
			builtins:     newLoader[builtinsReply](app, "builtinMods.list", nil),
			market:       newLoader[marketReply](app, "plugins.market", nil),
			installSpec:  ui.NewSignal(""),
			busy:         ui.NewSignal(false),
			err:          ui.NewSignal(""),
			removeOpen:   ui.NewSignal(false),
			removeID:     ui.NewSignal(""),
			removeName:   ui.NewSignal(""),
			removeLinked: ui.NewSignal(false),
			installOpen:  ui.NewSignal(false),
		}
	}).(*modsState)
}

func (ms *modsState) reload() {
	ms.plugins.reload()
	ms.builtins.reload()
	ms.market.reload()
}

func (ms *modsState) toast(msg string) {
	if msg == "" || ms.ctx == nil {
		return
	}
	ms.ctx.AddToast(ui.Toast{Title: msg, Type: "error"})
}

func (ms *modsState) run(op string, args map[string]any, timeout time.Duration, done func(ok bool)) {
	ms.busy.Set(true)
	ms.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		err := ms.plugins.app.Client.Request(ctx, op, args, nil)
		ms.plugins.app.Post(func() {
			ms.busy.Set(false)
			if err != nil {
				msg := errorText(err)
				ms.err.Set(msg)
				ms.toast(msg)
				ms.reload()
				if done != nil {
					done(false)
				}
				return
			}
			ms.reload()
			mods.Reload(ms.plugins.app)
			if done != nil {
				done(true)
			}
		})
	}()
}

func modsView(app *state.App, m *model) {
	sz := typeScale(app)
	ms := modsFor(m)
	if c := ui.Current(); c != nil {
		ms.ctx = c
	}
	ms.plugins.ensure()
	ms.builtins.ensure()
	ms.market.ensure()

	confirmDialog(app, "mods-remove", ms.removeOpen,
		func() string { return i18n.T("settings.mods.remove") },
		func() string {
			name := ms.removeName.Get()
			if ms.removeLinked.Get() {
				return tf("settings.mods.removeLinkedAsk", "name", name)
			}
			return tf("settings.mods.removeAsk", "name", name)
		},
		func() string { return i18n.T("settings.mods.remove") }, true,
		func() {
			id := ms.removeID.Peek()
			ms.run("plugin.remove", map[string]any{"id": id}, 60*time.Second, nil)
		})
	confirmDialog(app, "mods-install", ms.installOpen,
		func() string { return i18n.T("settings.mods.installTitle") },
		func() string { return tf("settings.mods.installAsk", "spec", strings.TrimSpace(ms.installSpec.Get())) },
		func() string { return i18n.T("settings.mods.installAction") }, false,
		func() {
			spec := strings.TrimSpace(ms.installSpec.Peek())
			if modSpecRe.MatchString(spec) {
				ms.run("plugin.install", map[string]any{"spec": spec}, 200*time.Second, func(ok bool) {
					if ok {
						ms.installSpec.Set("")
					}
				})
			}
		})

	installedGroup := settingGroup(app, "settings.mods.installed", func() {
		ui.Show(func() bool { return ms.plugins.loaded.Get() == 1 }, func() {
			rows := func() []modRow { return ms.plugins.data.Get().Plugins }
			ui.Show(func() bool { return len(rows()) == 0 }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14)).Children(func() {
					ui.Text(tr("settings.mods.none")).Style(
						s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.For(rows, func(p modRow) string { return p.ID }, func(p modRow) {
					withDivider(app, func() bool {
						list := ms.plugins.data.Get().Plugins
						return len(list) == 0 || list[0].ID == p.ID
					}, func() { modsInstalledRow(app, ms, p) })
				})
			})
		}, func() {
			ui.Column().Style(s.Padding(10, 14)).Children(func() {
				loaderStatus(app, ms.plugins, "mods-plugins", "settings.about.loadFailed", func() { ms.plugins.reset() })
			})
		})
	})
	registerRowRef(app, "mods.installed", &installedGroup)

	builtinGroup := settingGroup(app, "settings.mods.builtin", func() {
		ui.Show(func() bool { return ms.builtins.loaded.Get() == 1 }, func() {
			rows := func() []builtinMod { return ms.builtins.data.Get().Mods }
			ui.For(rows, func(p builtinMod) string { return p.ID }, func(p builtinMod) {
				withDivider(app, func() bool {
					list := ms.builtins.data.Get().Mods
					return len(list) == 0 || list[0].ID == p.ID
				}, func() { modsBuiltinRow(app, ms, p) })
			})
		}, func() {
			ui.Column().Style(s.Padding(10, 14)).Children(func() {
				loaderStatus(app, ms.builtins, "mods-builtins", "settings.about.loadFailed", func() { ms.builtins.reset() })
			})
		})
	})
	registerRowRef(app, "mods.builtin", &builtinGroup)

	marketGroup := settingGroupFoot(app, "settings.mods.market", func() string {
		if ms.market.loaded.Get() == 1 && ms.market.data.Get().Offline {
			return i18n.T("settings.mods.marketOffline")
		}
		return ""
	}, func() {
		ui.Show(func() bool { return ms.market.loaded.Get() == 1 }, func() {
			entries := func() []marketEntry { return ms.market.data.Get().Entries }
			ui.Show(func() bool { return len(entries()) == 0 }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14)).Children(func() {
					ui.Text(tr("settings.mods.marketEmpty")).Style(
						s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.For(entries, func(e marketEntry) string { return e.Ref }, func(e marketEntry) {
					withDivider(app, func() bool {
						list := ms.market.data.Get().Entries
						return len(list) == 0 || list[0].Ref == e.Ref
					}, func() { modsMarketRow(app, ms, e) })
				})
			})
		}, func() {
			ui.Column().Style(s.Padding(10, 14)).Children(func() {
				loaderStatus(app, ms.market, "mods-market", "settings.about.loadFailed", func() { ms.market.reset() })
			})
		})
	})
	registerRowRef(app, "mods.market", &marketGroup)

	settingGroup(app, "", func() {
		settingRow(app, "mods.install", tr("settings.mods.install"), nil, func() {
			input := ui.TextInput(ms.installSpec)
			input.Placeholder(tr("settings.mods.installPlaceholder"))
			input.Label(tr("settings.mods.install"))
			input.OnSubmit(func() {
				spec := strings.TrimSpace(ms.installSpec.Peek())
				if !modSpecRe.MatchString(spec) {
					ms.err.Set(i18n.Peek("settings.mods.specInvalid"))
					return
				}
				ms.installOpen.Set(true)
			})
			input.Key("mods-install-spec").Style(s.Of(inputStyle(app), s.Width(220)))
			settingButton(app, "mods-install-button", tr("settings.mods.installAction"), true,
				func() bool {
					if ms.busy.Get() {
						return true
					}
					return !modSpecRe.MatchString(strings.TrimSpace(ms.installSpec.Get()))
				}, func() { ms.installOpen.Set(true) })
		})
	})

	ui.Show(func() bool { return ms.err.Get() != "" }, func() {
		ui.Text(func() string { return ms.err.Get() }).Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
	}, func() {})
}

func modsInstalledRow(app *state.App, ms *modsState, p modRow) {
	name := p.Name
	if name == "" {
		name = p.ID
	}
	enabledSig := ui.NewSignal(p.Enabled)
	ui.Watch(enabledSig.Get, func(v, _ bool) {
		if cur, ok := modsFind(ms, p.ID); ok && cur.Enabled != v {
			ms.run("plugin.setEnabled", map[string]any{"id": p.ID, "enabled": v}, 20*time.Second, nil)
		}
	})
	ui.Watch(func() bool {
		cur, ok := modsFind(ms, p.ID)
		if !ok {
			return false
		}
		return cur.Enabled
	}, func(v, _ bool) {
		if enabledSig.Peek() != v {
			enabledSig.Set(v)
		}
	})
	hint := func() string {
		cur, ok := modsFind(ms, p.ID)
		if !ok {
			cur = p
		}
		var bits []string
		if cur.Description != "" {
			bits = append(bits, cur.Description)
		}
		if cur.Version != "" {
			bits = append(bits, tf("settings.mods.version", "version", cur.Version))
		}
		if cur.Linked {
			bits = append(bits, i18n.T("settings.mods.linked"))
		}
		if !cur.PlatformOK {
			bits = append(bits, i18n.T("settings.mods.platformBad"))
		}
		if cur.UpdateAvailable {
			bits = append(bits, i18n.T("settings.mods.updateAvailable"))
		}
		return strings.Join(bits, " · ")
	}
	settingRow(app, "mods.item:"+p.ID, func() string { return name }, hint, func() {
		ui.Row().Style(s.Align(s.Center), s.Gap(12)).Children(func() {
			dangerButton(app, "mods-remove:"+p.ID, tr("settings.mods.remove"),
				func() bool { return ms.busy.Get() }, func() {
					ms.removeID.Set(p.ID)
					ms.removeName.Set(name)
					ms.removeLinked.Set(p.Linked)
					ms.removeOpen.Set(true)
				})
			ui.Switch(enabledSig, "").Key("mods-toggle:" + p.ID).
				Label(func() string { return tf("settings.mods.enableLabel", "name", name) })
		})
	})
}

func modsMarketRow(app *state.App, ms *modsState, e marketEntry) {
	sz := typeScale(app)
	name := e.Ref
	if parts := strings.Split(e.Ref, "/"); len(parts) > 0 && parts[len(parts)-1] != "" {
		name = parts[len(parts)-1]
	}
	hint := func() string {
		bits := make([]string, 0, 3)
		if e.Desc != "" {
			bits = append(bits, e.Desc)
		}
		if e.FirstParty {
			bits = append(bits, i18n.T("settings.mods.byRove"))
		} else if e.Stars != nil {
			bits = append(bits, tf("settings.mods.stars", "stars", strconv.Itoa(*e.Stars)))
		}
		return strings.Join(bits, " · ")
	}
	installedNow := func() bool {
		for _, cur := range ms.market.data.Get().Entries {
			if cur.Ref == e.Ref {
				return cur.Installed
			}
		}
		return e.Installed
	}
	settingRow(app, "mods.market:"+e.Ref, func() string { return name }, hint, func() {
		ui.Show(installedNow, func() {
			ui.Text(tr("settings.mods.installedTag")).Style(
				s.FontSize(sz.Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			settingButton(app, "mods-market-install:"+e.Ref, tr("settings.mods.review"), false, func() bool {
				return ms.busy.Get()
			}, func() {
				ms.installSpec.Set(e.Ref)
				ms.installOpen.Set(true)
			})
		})
	})
}

func modsFind(ms *modsState, id string) (modRow, bool) {
	for _, p := range ms.plugins.data.Get().Plugins {
		if p.ID == id {
			return p, true
		}
	}
	return modRow{}, false
}

func modsBuiltinRow(app *state.App, ms *modsState, p builtinMod) {
	sig := ui.NewSignal(p.Installed)
	ui.Watch(sig.Get, func(v, _ bool) {
		if cur, ok := modsBuiltinFind(ms, p.ID); ok && cur.Installed != v {
			ms.run("builtinMod.setInstalled", map[string]any{"id": p.ID, "installed": v}, 20*time.Second, nil)
		}
	})
	ui.Watch(func() bool {
		cur, ok := modsBuiltinFind(ms, p.ID)
		if !ok {
			return false
		}
		return cur.Installed
	}, func(v, _ bool) {
		if sig.Peek() != v {
			sig.Set(v)
		}
	})
	settingRow(app, "mods.builtin:"+p.ID, func() string { return p.Name }, func() string { return p.Description }, func() {
		ui.Switch(sig, "").Key("mods-builtin-toggle:" + p.ID).
			Label(func() string { return tf("settings.mods.enableLabel", "name", p.Name) })
	})
}

func modsBuiltinFind(ms *modsState, id string) (builtinMod, bool) {
	for _, p := range ms.builtins.data.Get().Mods {
		if p.ID == id {
			return p, true
		}
	}
	return builtinMod{}, false
}
