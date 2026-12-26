package settings

import (
	"strings"
	"sync"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func registerMods(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "mods",
		Title: func() string { return i18n.Peek("mods.title") },
		Icon:  "apps",
		View:  modsPage,
	})
}

func modsPage(app *state.App, _ *feature.Registry) {
	m := modsFor(app)
	c := ui.Current()
	m.ctx = c
	app.Attach(c)
	m.plugins.visit()
	m.builtins.visit()
	m.market.visit()
	ui.Shortcut(0, ui.KeyEscape, func() {
		if app.Page.Peek() == "mods" && !c.FocusTakesText() {
			app.Page.Set("")
		}
	})
	installDialog(app, m)
	removeModDialog(app, m)

	scroll := ui.ScrollView()
	feature := func(id string) {
		m.chosen.Set("market")
		m.featured.Set(id)
		scroll.ScrollTo(0, 0)
	}
	scroll.Style(
		s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
		s.Background(paint(app, func(p theme.Palette) s.Color { return p.Paper })),
	).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Justify(s.Center), s.Align(s.Start),
			s.Padding(0, 24, 16, 24), s.PaddingTop(func() float32 { return when(app.SidebarOpen.Get(), 24, 48) }),
		).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.MaxWidth(1216), s.Gap(12)).Children(func() {
				modsHead(app, m)
				ui.DynamicOn(m.tab, func(tab string) {
					ui.Column().Style(s.Width(s.Fill), s.Gap(20)).Children(func() {
						if tab == "market" {
							modMarket(app, m, feature)
						} else {
							installedMods(app, m, feature)
						}
					})
				})
			})
		})
	})
}

func modsHead(app *state.App, m *modsModel) {
	ui.Row().Style(
		s.Width(s.Fill), s.Wrap(true), s.GapX(16), s.GapY(8), s.Align(s.Start), s.Justify(s.SpaceBetween),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
			ui.Text(tr("mods.title")).Style(
				s.FontSize(pageScale(app).Display), s.FontWeight(s.Semibold), s.TextColor(paint(app, inkTone)),
			)
			ui.Text(tr("mods.manage.about")).Style(
				s.FontSize(pageScale(app).Body), s.LineHeight(theme.BodyLineHeight), s.TextColor(paint(app, mutedTone)),
			)
		})
		segmentedChoice(app, "mods-tab", func() []string { return []string{"market", "installed"} }, func(id string) string {
			if id == "market" {
				return i18n.T("mods.manage.tabMarket")
			}
			return i18n.T("mods.manage.tabInstalled")
		}, m.litTab, m.chosen.Set)
	})
}

func installedMods(app *state.App, m *modsModel, feature func(string)) {
	loaded := func() bool { return m.plugins.loaded.Get() == 1 }
	pagePending(app, m.plugins, "mods", "mods.loadFailed", 4, 28)
	ids := func() []string {
		var out []string
		for _, p := range m.plugins.data.Get().Plugins {
			out = append(out, p.ID)
		}
		return out
	}
	ui.Show(func() bool { return loaded() && len(ids()) == 0 }, func() {
		metaText(app, tr("mods.manage.none"), mutedTone)
	})
	ui.Show(func() bool { return loaded() && len(ids()) > 0 }, func() {
		modGroup(app, tr("mods.manage.installed"), func() {
			ui.For(ids, func(id string) string { return id }, func(id string) { installedCard(app, m, id) })
		})
	})
	ui.Show(func() bool { return loaded() && len(m.builtins.data.Get().Mods) > 0 }, func() {
		modGroup(app, tr("mods.builtIn"), func() {
			ui.For(func() []string { return builtinIDs(m) }, func(id string) string { return id }, func(id string) {
				builtinCard(app, m, id)
			})
		})
	})
	ui.Show(func() bool { return loaded() && !m.hasFlow() }, func() {
		ui.Row().Style(modPanel(app), s.Gap(12), s.Align(s.Center)).Children(func() {
			modMark(app, "GitHub Flow", "brand-github", "")
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				modName(app, func() string { return "GitHub Flow" })
				metaText(app, tr("mods.manage.flowTry"), mutedTone)
			})
			pageButton(app, "mod-try-flow", tr("mods.manage.preview"), pageButtonLook{}, func() { feature("flow") })
		})
	})
	ui.Show(loaded, func() { installFromGithub(app, m) })
}

func builtinIDs(m *modsModel) []string {
	var out []string
	for _, mod := range m.builtins.data.Get().Mods {
		out = append(out, mod.ID)
	}
	return out
}

func installedCard(app *state.App, m *modsModel, id string) {
	row := func() modRow { return m.plugin(id) }
	name := func() string { return row().name() }
	ui.DynamicOn(func() string { return row().Icon }, func(icon string) {
		modCard(app, modCardLook{
			key: id, name: name, image: icon,
			meta:  func() string { return row().meta() },
			about: func() string { return row().about() },
		}, func() {
			pageMore(app, "mod-more:"+id, func() string { return tf("mods.manage.more", "name", name()) }, func() []pageMenuItem {
				return []pageMenuItem{{label: i18n.Peek("mods.manage.remove"), danger: true, run: func() { m.askRemove(id) }}}
			})
			pageSwitch("mod-toggle:"+id, name, func() bool { return row().Enabled }, func(on bool, failed func()) {
				m.setEnabled(id, on, failed)
			})
		})
	})
}

func builtinCard(app *state.App, m *modsModel, id string) {
	mod := func() builtinMod { found, _ := m.builtin(id); return found }
	name := func() string { return mod().Name }
	modCard(app, modCardLook{
		key: "builtin:" + id, name: name, glyph: builtinGlyphs[id], meta: tr("mods.builtIn"),
		about: func() string { return mod().Description },
	}, func() {
		pageSwitch("mod-toggle:builtin:"+id, name, func() bool { return mod().Installed }, func(on bool, failed func()) {
			m.setBuiltin(id, on, failed)
		})
	})
}

func modGroup(app *state.App, label func() string, cards func()) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		metaText(app, label, mutedTone).Style(s.FontWeight(s.Medium))
		modGrid(cards)
	})
}

func modGrid(cards func()) {
	ui.Box().Style(s.Width(s.Fill), s.Columns(s.RepeatAutoFill(s.Fr(1).Min(272))), s.Gap(12)).Children(cards)
}

func modPanel(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.MinWidth(0), s.Padding(16), s.Radius(12), s.BorderWidth(1),
		s.Background(paint(app, func(p theme.Palette) s.Color { return p.Surface })),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
	)
}

func modName(app *state.App, name func() string) {
	ui.Text(name).Style(
		s.FontSize(pageScale(app).Body), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight),
		s.SingleLine(true), s.TextColor(paint(app, inkTone)),
	).TooltipTruncated()
}

type modCardLook struct {
	key, glyph, image string
	name, meta, about func() string
}

func modCard(app *state.App, look modCardLook, actions func()) {
	ui.Column().Style(modPanel(app), s.Gap(8)).Key("mod-card:" + look.key).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(8), s.Align(s.Center)).Children(func() {
			modMark(app, ui.Untrack(look.name), look.glyph, look.image)
			ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
				modName(app, look.name)
				metaText(app, look.meta, subtleTone).Style(s.SingleLine(true)).TooltipTruncated()
			})
			actions()
		})
		codeNote(app, look.about, mutedTone).Style(s.MaxLines(2)).TooltipTruncated()
	})
}

var builtinGlyphs = map[string]string{"kanban": "layout-kanban", "issues": "circle-dot", "magpie": "magpie"}

var magpieMark = sync.OnceValue(func() icons.EngineIcon { return icons.ParseEngineIcon(&magpieIcon) })

func modMark(app *state.App, name, glyph, image string) {
	if image != "" {
		if img, err := icons.DecodeDataURL(image); err == nil {
			ui.Image(func() ui.ImageSource { return img }).Fit(ui.Contain).
				Style(s.Width(32), s.Height(32), s.Radius(8), s.NoShrink(true))
			return
		}
	}
	ui.Box().Style(
		s.Width(32), s.Height(32), s.Radius(8), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
		s.Background(paint(app, func(p theme.Palette) s.Color { return p.Inset })),
	).AccessHidden(true).Children(func() {
		glyphStyle := s.Of(s.Width(16), s.Height(16), s.TextColor(paint(app, mutedTone)))
		switch {
		case glyph == "magpie" && magpieMark().SVG != nil:
			ui.Icon(magpieMark().SVG).Style(glyphStyle)
		case glyph != "" && glyph != "magpie":
			icons.Icon(glyph).Style(glyphStyle)
		default:
			ui.Text(monogram(name)).Style(
				s.Font(theme.MonoFont), s.FontSize(pageScale(app).Mono), s.FontWeight(s.Semibold),
				s.TextColor(paint(app, mutedTone)),
			)
		}
	})
}

func monogram(name string) string {
	words := strings.FieldsFunc(name, func(r rune) bool { return unicode.IsSpace(r) || strings.ContainsRune("._-", r) })
	if strings.Contains(name, ".") && !strings.Contains(name, " ") && len(words) > 1 {
		words = words[len(words)-1:]
	}
	var out strings.Builder
	for _, word := range words[:min(2, len(words))] {
		out.WriteRune(unicode.ToUpper([]rune(word)[0]))
	}
	return out.String()
}
