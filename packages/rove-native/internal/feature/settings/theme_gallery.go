package settings

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type galleryTheme struct {
	Name      string            `json:"name"`
	ID        string            `json:"id"`
	Label     string            `json:"label"`
	Installed bool              `json:"installed"`
	Package   bool              `json:"package"`
	Dark      map[string]string `json:"dark"`
	Light     map[string]string `json:"light"`
}

type hostedThemes struct {
	Themes []galleryTheme `json:"themes"`
	Dir    string         `json:"dir"`
}

type terminalThemes struct {
	Terminals []galleryTheme `json:"terminals"`
}

type galleryState struct {
	hosted    *loader[hostedThemes]
	terminals *loader[terminalThemes]
	editing   *ui.Signal[string]
	browsing  *ui.Signal[bool]
	busy      *ui.Signal[string]
	failed    *ui.Signal[string]
	askFailed *ui.Signal[bool]
}

func galleryFor(m *model) *galleryState {
	return m.stateOf("themeGallery", func() any {
		return &galleryState{
			hosted:    newLoader[hostedThemes](m.app, "theme.hosted", nil),
			terminals: newLoader[terminalThemes](m.app, "theme.terminals", nil),
			editing:   ui.NewSignal(""),
			browsing:  ui.NewSignal(false),
			busy:      ui.NewSignal(""),
			failed:    ui.NewSignal(""),
			askFailed: ui.NewSignal(false),
		}
	}).(*galleryState)
}

func themeSlotPref(slot string) string {
	if slot == "light" {
		return "themeLight"
	}
	return "themeDark"
}

func (m *model) themeName(slot string) string {
	cur := m.current()
	return cur.str(themeSlotPref(slot), cur.str("theme", "claude"))
}

func (g *galleryState) slot(app *state.App, m *model) string {
	mode := m.current().str("themeMode", "auto")
	if mode == "light" || mode == "dark" {
		return mode
	}
	if e := g.editing.Get(); e != "" {
		return e
	}
	if app.Palette.Get().Dark {
		return "dark"
	}
	return "light"
}

func (m *model) preview(slot string, slots map[string]string) {
	if len(slots) == 0 {
		return
	}
	p := theme.FromSlots(slot == "dark", m.peek().str("focusAccent", "primary"), slots)
	m.app.Palettes.Set(theme.Palettes{Light: p, Dark: p})
}

func (m *model) endPreview() {
	m.applySideEffects(m.peek())
}

func (g *galleryState) apply(m *model, slot, op string, args map[string]any, busy string) {
	if g.busy.Peek() != "" {
		return
	}
	g.busy.Set(busy)
	g.failed.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var reply struct {
			Name string `json:"name"`
		}
		err := m.app.Client.Request(ctx, op, args, &reply)
		m.app.Post(func() {
			g.busy.Set("")
			if err != nil {
				g.failed.Set(busy)
				return
			}
			name := reply.Name
			if v, ok := args["name"].(string); ok {
				name = v
			}
			if name != "" {
				m.setPrefDone(themeSlotPref(slot), name, func(bool) { go m.reload() })
			}
			if op == "theme.importTerminal" {
				go g.terminals.load()
			} else {
				go g.hosted.load()
			}
		})
	}()
}

func themeRow(app *state.App, m *model) {
	g := galleryFor(m)
	g.hosted.ensure()
	g.terminals.ensure()
	ui.OnCleanup(m.endPreview)
	settingStackRow(app, "appearance.theme", tr("settings.appearance.theme"), tr("settings.appearance.themePreviewHint"), func() {
		ui.Show(func() bool { return m.current().str("themeMode", "auto") == "auto" }, func() {
			ui.Row().Style(s.Width(s.Fill)).Children(func() {
				segmented(app, "appearance-slot", []string{"light", "dark"}, func(slot string) string {
					key := "settings.appearance.themeLight"
					if slot == "dark" {
						key = "settings.appearance.themeDark"
					}
					return tr(key)() + " · " + m.themeName(slot)
				}, func() string { return g.slot(app, m) }, g.editing.Set)
			})
		}, func() {})
		ui.DynamicOn(func() string { return g.slot(app, m) }, func(slot string) {
			galleryGroups(app, m, g, slot)
		})
	})
}

func groupLabel(app *state.App, label func() string) {
	ui.Text(label).Style(
		s.FontSize(kit.Type(app).Meta), s.Wrap(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
	)
}

func themeGrid(build func()) {
	ui.Row().Style(s.Width(s.Fill), s.Columns(s.RepeatAutoFill(s.Fr(1).Min(96))), s.Gap(8)).Children(build)
}

func (m *model) installedThemes(slot string) []bridge.ThemeEntry {
	var out []bridge.ThemeEntry
	for _, t := range m.current().themes {
		if t.Mode == "" || t.Mode == slot {
			out = append(out, t)
		}
	}
	return out
}

func galleryGroups(app *state.App, m *model, g *galleryState, slot string) {
	installed := func() []bridge.ThemeEntry { return m.installedThemes(slot) }
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		ui.Show(func() bool { return len(installed()) == 0 }, func() {
			groupLabel(app, tr("settings.appearance.themeEmpty"))
		}, func() {
			groupLabel(app, tr("settings.appearance.themeInstalled"))
			themeGrid(func() {
				ui.For(installed, func(t bridge.ThemeEntry) string { return t.Name }, func(t bridge.ThemeEntry) {
					slots := t.Dark
					if slot == "light" {
						slots = t.Light
					}
					tag := ""
					if !t.Bundled {
						tag = "settings.appearance.themeUser"
					}
					themeCard(app, m, themeCardSpec{
						key: "setting-theme:" + slot + ":" + t.Name, slot: slot, name: t.Name, slots: slots,
						active: func() bool { return m.themeName(slot) == t.Name },
						tag:    func() string { return tr0(tag) },
						click:  func() { m.setPref(themeSlotPref(slot), t.Name) },
					})
				})
			})
		})
	})
	terminals := func() []galleryTheme { return g.terminals.data.Get().Terminals }
	ui.Show(func() bool { return len(terminals()) > 0 }, func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			groupLabel(app, tr("settings.appearance.themeTerminals"))
			groupLabel(app, tr("settings.appearance.themeTerminalsHint"))
			themeGrid(func() {
				ui.For(terminals, func(t galleryTheme) string { return t.ID }, func(t galleryTheme) {
					busy := "terminal:" + t.ID
					slots := t.Dark
					if slot == "light" {
						slots = t.Light
					}
					themeCard(app, m, themeCardSpec{
						key: "setting-terminal-theme:" + t.ID, slot: slot, name: t.Label, slots: slots,
						active: func() bool { return false },
						tag: func() string {
							switch {
							case g.busy.Get() == busy:
								return tr0("settings.appearance.themeImporting")
							case g.failed.Get() == busy:
								return tr0("settings.appearance.themeImportFailed")
							case slices.ContainsFunc(installed(), func(x bridge.ThemeEntry) bool { return x.Name == t.Name }):
								return tr0("settings.appearance.themeSync")
							}
							return tr0("settings.appearance.themeImport")
						},
						click: func() { g.apply(m, slot, "theme.importTerminal", map[string]any{"terminal": t.ID}, busy) },
					})
				})
			})
		})
	}, func() {})
	more := func() []galleryTheme {
		var out []galleryTheme
		have := installed()
		for _, t := range g.hosted.data.Get().Themes {
			slots := t.Dark
			if slot == "light" {
				slots = t.Light
			}
			if len(slots) == 0 || slices.ContainsFunc(have, func(x bridge.ThemeEntry) bool { return x.Name == t.Name }) {
				continue
			}
			out = append(out, t)
		}
		return out
	}
	ui.Show(func() bool { return len(more()) > 0 }, func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
			label := func() string {
				if g.browsing.Get() {
					return tr0("settings.appearance.themeHide")
				}
				return strings.ReplaceAll(tr0("settings.appearance.themeBrowse"), "{count}", strconv.Itoa(len(more())))
			}
			ui.Row().Style(s.Gap(4), s.Align(s.Center), s.Cursor(s.CursorPointer), s.Radius(6)).
				OnClick(func() { g.browsing.Set(!g.browsing.Peek()) }).
				Key("appearance-theme-browse").Role(ui.RoleButton).Label(label).Children(func() {
				ui.Dynamic(func() {
					name := "chevron-right"
					if g.browsing.Get() {
						name = "chevron-down"
					}
					navIcon(name).Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
				})
				ui.Text(label).Style(s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Accent }))
			})
			ui.Show(g.browsing.Get, func() {
				ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
					groupLabel(app, tr("settings.appearance.themeMoreHint"))
					themeGrid(func() {
						ui.For(more, func(t galleryTheme) string { return t.Name }, func(t galleryTheme) {
							busy := "hosted:" + t.Name
							slots := t.Dark
							if slot == "light" {
								slots = t.Light
							}
							themeCard(app, m, themeCardSpec{
								key: "setting-hosted-theme:" + t.Name, slot: slot, name: t.Name, slots: slots,
								active: func() bool { return false },
								tag: func() string {
									switch {
									case g.busy.Get() == busy:
										return tr0("settings.appearance.themeInstalling")
									case g.failed.Get() == busy:
										return tr0("settings.appearance.themeInstallFailed")
									case t.Package:
										return tr0("settings.appearance.themePackage")
									}
									return tr0("settings.appearance.themeGet")
								},
								click: func() { g.apply(m, slot, "theme.install", map[string]any{"name": t.Name}, busy) },
							})
						})
					})
				})
			}, func() {})
		})
	}, func() {})
	ui.Show(func() bool { return g.hosted.data.Get().Dir != "" }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			settingButton(app, "appearance-theme-agent", tr("settings.appearance.themeAgent"), false, nil, func() {
				prompt := strings.ReplaceAll(tr0("settings.appearance.themeAgentPrompt"), "{dir}", g.hosted.data.Peek().Dir)
				g.askFailed.Set(false)
				openAgentSessionThen(app, prompt, func(error) { g.askFailed.Set(true) })
			})
			groupLabel(app, func() string {
				if g.askFailed.Get() {
					return tr0("settings.appearance.themeAgentFailed")
				}
				return tr0("settings.appearance.themeAgentHint")
			})
		})
	}, func() {})
}

type themeCardSpec struct {
	key, slot, name string
	slots           map[string]string
	active          func() bool
	tag             func() string
	click           func()
}

func slotColor(slots map[string]string, key string, fallback s.Color) s.Color {
	if raw := slots[key]; raw != "" {
		if c, err := s.ParseHex(raw); err == nil {
			return c
		}
	}
	return fallback
}

func themeCard(app *state.App, m *model, c themeCardSpec) {
	ui.Column().Style(
		s.Padding(6), s.Gap(6), s.Radius(8), s.Cursor(s.CursorPointer), s.MinWidth(0),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			if c.active() {
				return app.Palette.Get().Accent
			}
			return s.Transparent
		}),
		s.Background(func() s.Color {
			if c.active() {
				return app.Palette.Get().AccentSoft
			}
			return s.Transparent
		}),
	).OnHover(func(in bool) {
		if in {
			m.preview(c.slot, c.slots)
		} else {
			m.endPreview()
		}
	}).OnClick(c.click).Key(c.key).Role(ui.RoleButton).Label(c.name).Children(func() {
		themeSwatch(app, c.slots)
		ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(4)).Children(func() {
			ui.Text(c.name).Style(
				s.FontSize(kit.Type(app).Meta), s.Grow(1), s.MinWidth(0), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(c.tag).Style(
				s.FontSize(kit.Type(app).Meta), s.Shrink(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}

func themeSwatch(app *state.App, slots map[string]string) {
	pal := app.Palette.Peek()
	color := func(key string, fallback s.Color) s.Color { return slotColor(slots, key, fallback) }
	primary := color("primary", pal.Accent)
	muted := color("textMuted", pal.Muted)
	bar := func(width float32, c s.Color) {
		ui.Box().Style(s.Width(s.Percent(width)), s.Height(3), s.Radius(2), s.Background(c))
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Height(36), s.Radius(6), s.Overflow(s.Clip),
		s.BorderWidth(1), s.BorderColor(color("border", pal.Line)), s.Background(color("background", pal.Paper)),
	).Children(func() {
		ui.Column().Style(s.Width(s.Percent(40)), s.Height(s.Fill), s.Padding(5), s.Gap(4), s.Background(color("backgroundPanel", pal.Surface))).Children(func() {
			bar(70, primary)
			bar(85, muted)
			bar(55, muted)
		})
		ui.Column().Style(s.Grow(1), s.Height(s.Fill), s.Padding(5), s.Gap(3)).Children(func() {
			bar(90, color("text", pal.Ink))
			bar(65, muted)
			bar(40, color("accent", primary))
			ui.Row().Style(s.Gap(3)).Children(func() {
				for _, c := range []s.Color{color("success", pal.Success), color("warning", pal.Warning), color("error", pal.Error), color("info", pal.Info)} {
					ui.Box().Style(s.Width(4), s.Height(4), s.Radius(2), s.Background(c))
				}
			})
		})
	})
}
