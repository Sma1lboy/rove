package update

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func notesRange(app *state.App, m *Model, sz theme.TypeScale, notes []note) {
	for _, n := range notes {
		ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.MarginTop(4), s.NoShrink(true)).Children(func() {
			ui.Text("v"+n.Version).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Body), s.FontWeight(s.Semibold),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			releaseNotes(app, m, sz, n)
		})
	}
}

// releaseNotes must run inside a Dynamic: it reads the locale once.
func releaseNotes(app *state.App, m *Model, sz theme.TypeScale, n note) {
	g := groupNotes(n.Body)
	ui.Column().Style(s.Width(s.Fill), s.Gap(16), s.NoShrink(true)).Children(func() {
		if g.preface != "" {
			noteBlocks(app, sz, g.preface)
		}
		groups(app, sz, g.own, g.scoped)
		if g.otherCount == 0 {
			return
		}
		open, ok := m.otherSet[n.Version]
		if !ok {
			open = ui.NewSignal(g.ownCount == 0)
			m.otherSet[n.Version] = open
		}
		ui.Collapsible(fill("update.otherClients", "count", strconv.Itoa(g.otherCount)), open, func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(16), s.PaddingTop(8)).Children(func() {
				groups(app, sz, g.other, g.scoped)
			})
		})
	})
}

func groups(app *state.App, sz theme.TypeScale, list []bumpGroup, scoped bool) {
	for _, group := range list {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			if group.heading != "" {
				ui.Text(group.heading).Style(
					s.FontSize(sz.Body), s.FontWeight(s.Semibold), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			}
			for _, sec := range group.sections {
				ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
					if scoped {
						scopeHead(app, sz, sec)
					}
					noteBlocks(app, sz, strings.Join(sec.entries, "\n\n"))
				})
			}
		})
	}
}

func scopeHead(app *state.App, sz theme.TypeScale, sec scopeSection) {
	ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(fill("update.scope."+sec.scope)).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Box().Style(
			s.Padding(0, 8), s.Radius(999),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.Text(strconv.Itoa(len(sec.entries))).Style(s.FontSize(sz.Meta), s.TextColor(muted(app)))
		})
	})
}

func noteBlocks(app *state.App, sz theme.TypeScale, body string) {
	source := noteSource(body)
	markdown.View(func() string { return source }, notesMD(app, sz.Body()))
}

func notesMD(app *state.App, size float32) *markdown.Options {
	pal := app.Palettes.Peek()
	th := theme.MarkdownTheme(pal.Light, pal.Dark)
	th.FontSize = size
	th.LineHeight = 1.55
	th.Text = s.LightDark(pal.Light.Ink, pal.Dark.Ink)
	th.Strong = th.Text
	th.Muted = s.LightDark(pal.Light.LineActive, pal.Dark.LineActive)
	th.Link = s.LightDark(pal.Light.Accent, pal.Dark.Accent)
	th.QuoteText = s.LightDark(pal.Light.Muted, pal.Dark.Muted)
	th.LinkUnderline = true
	th.TableBorder = s.LightDark(pal.Light.Line, pal.Dark.Line)
	th.TableHeader = s.LightDark(pal.Light.Inset, pal.Dark.Inset)
	th.CodeBackground = s.LightDark(pal.Light.Inset, pal.Dark.Inset)
	th.CodeBlockBackground = th.CodeBackground
	th.CodeBlockBorder = th.TableBorder
	th.CodeBlockRadius = 6
	return &markdown.Options{Theme: th}
}
