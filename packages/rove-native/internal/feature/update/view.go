package update

import (
	"fmt"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    pageID,
		Title: func() string { return i18n.Peek("update.title") },
		Icon:  "chevron-up",
		View:  View,
	})
}

func View(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		app.Attach(c)
	}
	m.Begin(i18n.LocalePeek())
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	ui.Shortcut(0, ui.KeyU, func() { m.Update() })
	ui.Shortcut(0, ui.KeyR, func() { m.OpenRelease() })
	ui.Shortcut(0, ui.KeyQ, m.Close)
	ui.Shortcut(0, ui.KeyEscape, m.Close)
	ui.Shortcut(ui.Ctrl, ui.KeyC, m.Close)
	ui.Shortcut(0, ui.KeyEnter, m.Activate)
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		ui.Column().Style(
			s.Width(s.Fill), s.Height(s.Fill), s.Grow(1), s.MinHeight(0),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			header(app, m, sz)
			ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Column().Style(
					s.Width(s.Fill), s.MaxWidth(760), s.Gap(14), s.Padding(24, 28, 32, 28),
				).Children(func() {
					body(app, m, sz)
				})
			})
			footer(app, m, sz)
		})
	})
}

func muted(app *state.App) func() s.Color {
	return func() s.Color { return app.Palette.Get().Muted }
}

func header(app *state.App, m *Model, sz theme.TypeScale) {
	ui.Row().Style(
		s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(12), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("update.title") }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Box().Style(s.Grow(1))
		ui.Text(func() string { return i18n.T("update.closeHint") }).Style(
			s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(muted(app)),
		)
		pill(app, sz, "update-close", func() string { return i18n.T("update.close") }, false, nil, m.Close)
	})
}

func versionLine(app *state.App, m *Model, sz theme.TypeScale) {
	ui.Text(func() string {
		r := m.Reply.Get()
		cur := r.Current
		if cur == "" {
			if c := app.Conn.Get(); c.Hello != nil {
				cur = c.Hello.RoveVersion
			}
		}
		label := "—"
		if cur != "" {
			label = "v" + cur
		}
		if r.Info != nil && r.Info.Source != nil {
			label += " · " + i18n.T("update.sourceBuild")
			if r.Info.Source.Commit != "" {
				label += " " + r.Info.Source.Commit
			}
		}
		latest := "…"
		switch m.Phase.Get() {
		case phaseUnreachable:
			latest = "–"
		case phaseReady:
			if r.Info != nil {
				latest = "v" + r.Info.Latest
			}
		}
		return fmt.Sprintf("%s %s   %s %s", i18n.T("update.current"), label, i18n.T("update.latest"), latest)
	}).Key("update-versions").Style(
		s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			if m.Phase.Get() == phaseReady {
				if in := m.Reply.Get().Info; in != nil && in.HasUpdate {
					return p.Warning
				}
				return p.Ink
			}
			return p.Muted
		}),
	)
}

func line(app *state.App, sz theme.TypeScale, key string, text func() string, color func() s.Color) {
	ui.Text(text).Key(key).Style(s.FontSize(sz.Body), s.Wrap(true), s.TextColor(color))
}

func body(app *state.App, m *Model, sz theme.TypeScale) {
	versionLine(app, m, sz)
	ui.Dynamic(func() {
		ph := m.Phase.Get()
		r := m.Reply.Get()
		run := m.Run.Get()
		restarting := m.Restarting.Get()
		notice := m.Notice.Get()
		switch {
		case ph == phaseLoading:
			line(app, sz, "update-checking", func() string { return i18n.T("update.checking") }, muted(app))
		case ph == phaseUnreachable:
			line(app, sz, "update-unreachable", func() string {
				return i18n.T("update.latestUnknown") + ". " + i18n.T("update.registryRetry")
			}, func() s.Color { return app.Palette.Get().Warning })
			pill(app, sz, "update-retry", func() string { return i18n.T("update.retry") }, false, nil, func() {
				m.Retry(i18n.LocalePeek())
			})
		case r.Info != nil && !r.Info.HasUpdate:
			if r.Info.Source != nil {
				line(app, sz, "update-source", func() string { return i18n.T("update.sourceNote") }, muted(app))
			} else {
				line(app, sz, "update-uptodate", func() string { return i18n.T("update.upToDate") },
					func() s.Color { return app.Palette.Get().Success })
			}
		}
		if notice != "" {
			ui.Text(notice).Key("update-notice").Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		}
		if run != nil {
			runBlock(app, sz, run, restarting, r)
		}
		if ph == phaseReady && r.Info != nil && r.Info.HasUpdate {
			ui.Text(fill("update.changesHeader", "from", r.Info.Current, "to", r.Info.Latest)).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(muted(app)),
			)
			if len(r.Notes) == 0 {
				line(app, sz, "update-nonotes", func() string { return i18n.T("update.notesUnavailable") }, muted(app))
			}
			for _, n := range r.Notes {
				noteView(app, sz, n)
			}
		}
	})
}

func runBlock(app *state.App, sz theme.TypeScale, run *runStatus, restarting bool, r checkReply) {
	step := installStep(run.Output)
	if run.Running {
		ui.Row().Style(s.Gap(6)).Children(func() {
			for i := range 3 {
				idx := i
				ui.Box().Style(
					s.Width(28), s.Height(4), s.Radius(2),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						switch {
						case idx < step:
							return p.Success
						case idx == step:
							return p.Accent
						}
						return p.Inset
					}),
				)
			}
		})
	}
	labels := [3]string{"update.step1", "update.step2", "update.step3"}
	var text string
	var color func() s.Color
	switch {
	case run.Running:
		text = fill("update.step", "n", fmt.Sprint(step+1), "label", i18n.T(labels[step]))
		color = muted(app)
	case run.Code != nil && *run.Code == 0:
		latest := r.Current
		if r.Info != nil {
			latest = r.Info.Latest
		}
		text = fill("update.installed", "latest", latest)
		if restarting {
			text = i18n.T("update.restarting")
		}
		color = func() s.Color { return app.Palette.Get().Success }
	default:
		text = fill("update.failed", "code", codeText(run.Code))
		color = func() s.Color { return app.Palette.Get().Error }
	}
	ui.Text(text).Key("update-run").Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true), s.TextColor(color))
	if run.Output != "" {
		ui.Text(fill("update.running", "command", run.Command)).Style(
			s.FontSize(sz.Meta), s.TextColor(muted(app)), s.Wrap(true),
		)
		ui.Text(run.Output).Key("update-output").Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true), s.Padding(10, 12), s.Radius(8),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	}
}

func noteView(app *state.App, sz theme.TypeScale, n note) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		ui.Text("v"+n.Version).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Title), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		markdown.View(func() string { return n.Body }, notesMD(app, sz.Body()))
	})
}

func notesMD(app *state.App, size float32) *markdown.Options {
	pal := app.Palettes.Peek()
	th := theme.MarkdownTheme(pal.Light, pal.Dark)
	th.FontSize = size
	th.LineHeight = 1.5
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

func footer(app *state.App, m *Model, sz theme.TypeScale) {
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(10, 24), s.Gap(10), s.Align(s.Center),
		s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Dynamic(func() {
			_ = m.Reply.Get()
			_ = m.Phase.Get()
			_ = m.Run.Get()
			_ = m.Restarting.Get()
			url := m.ReleaseURL()
			if url == "" {
				ui.Text(func() string { return i18n.T("update.releaseUrlNone") }).Style(
					s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(muted(app)),
				)
				return
			}
			pill(app, sz, "update-release", func() string { return i18n.T("update.openRelease") }, false, nil, m.OpenRelease)
			if m.Installed() {
				pill(app, sz, "update-restart", func() string { return i18n.T("update.restart") }, true,
					func() bool { return m.Restarting.Get() }, m.Restart)
			} else if m.CanUpdate() {
				pill(app, sz, "update-run", func() string { return i18n.T("update.updateNow") }, true, nil, m.Update)
			}
		})
		ui.Box().Style(s.Grow(1))
		ui.Text(func() string { return i18n.T("update.keyHints") }).Style(
			s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(muted(app)),
		)
	})
}

func pill(app *state.App, sz theme.TypeScale, key string, label func() string, primary bool, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(28), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Opacity(func() float32 {
			if disabled != nil && disabled() {
				return 0.5
			}
			return 1
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if primary {
				if hovered.Get() {
					return p.Accent.Mix(p.Ink, 0.1)
				}
				return p.Accent
			}
			if hovered.Get() {
				return p.Hover
			}
			return p.Inset
		}),
		s.BorderWidth(func() float32 {
			if primary {
				return 0
			}
			return 1
		}),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).OnHover(hovered.Set).OnClick(func() {
		if disabled != nil && disabled() {
			return
		}
		onClick()
	}).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if primary {
					return p.Paper
				}
				return p.Ink
			}),
		)
	})
}
