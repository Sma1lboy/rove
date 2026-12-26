package update

import (
	"fmt"
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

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
					s.Width(s.Fill), s.MaxWidth(1216), s.Gap(12), s.Padding(16, 24, 32, 24),
				).Children(func() {
					body(app, m, sz)
				})
			})
		})
	})
}

func muted(app *state.App) func() s.Color {
	return func() s.Color { return app.Palette.Get().Muted }
}

func header(app *state.App, m *Model, sz theme.TypeScale) {
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(54), s.Padding(10, 24), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(func() string { return i18n.T("update.title") }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Box().Style(s.Grow(1))
		ui.Dynamic(func() {
			_ = m.Reply.Get()
			_ = m.Run.Get()
			_ = m.Restarting.Get()
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				if m.ReleaseURL() == "" {
					ui.Text(func() string { return i18n.T("update.releaseUrlNone") }).Style(
						s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(muted(app)),
					)
				} else {
					pill(app, sz, "update-release", func() string { return i18n.T("update.openRelease") }, false, nil, m.OpenRelease)
				}
				if m.Installed() {
					pill(app, sz, "update-restart", func() string { return i18n.T("update.restart") }, true,
						func() bool { return m.Restarting.Get() }, m.Restart)
				}
				if m.CanUpdate() {
					pill(app, sz, "update-run", func() string { return i18n.T("update.updateNow") }, true, nil, m.Update)
				}
			})
		})
	})
}

func versionLine(app *state.App, m *Model, sz theme.TypeScale) {
	text := func(key string, weight s.Weight, value func() string, color func() s.Color) {
		ui.Text(value).Key(key).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.FontWeight(weight), s.TextColor(color),
		)
	}
	ink := func() s.Color { return app.Palette.Get().Ink }
	unknown := func() bool { return m.Checked.Get() && m.Reply.Get().Info == nil }
	ui.Row().Key("update-versions").Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true)).Children(func() {
		text("update-current-label", s.Regular, func() string { return i18n.T("update.current") }, muted(app))
		text("update-current", s.Bold, func() string {
			r := m.Reply.Get()
			cur := r.Current
			if cur == "" {
				if c := app.Conn.Get(); c.Hello != nil {
					cur = c.Hello.RoveVersion
				}
			}
			label := "v" + cur
			if r.Info != nil && r.Info.Source != nil {
				label += " · " + i18n.T("update.sourceBuild")
				if r.Info.Source.Commit != "" {
					label += " " + r.Info.Source.Commit
				}
			}
			return label
		}, ink)
		text("update-latest-label", s.Regular, func() string { return i18n.T("update.latest") }, muted(app))
		text("update-latest", s.Bold, func() string {
			r := m.Reply.Get()
			switch {
			case unknown():
				return "–"
			case !m.Checked.Get():
				return "…"
			}
			return "v" + r.Info.Latest
		}, func() s.Color {
			p := app.Palette.Get()
			switch {
			case unknown() || !m.Checked.Get():
				return p.Muted
			case m.Reply.Get().Info.HasUpdate:
				return p.Warning
			}
			return p.Success
		})
	})
}

func line(app *state.App, sz theme.TypeScale, key string, text func() string, color func() s.Color) {
	ui.Text(text).Key(key).Style(s.FontSize(sz.Body), s.Wrap(true), s.TextColor(color))
}

func body(app *state.App, m *Model, sz theme.TypeScale) {
	versionLine(app, m, sz)
	ui.Dynamic(func() {
		checked := m.Checked.Get()
		r := m.Reply.Get()
		run := m.Run.Get()
		restarting := m.Restarting.Get()
		notice := m.Notice.Get()
		switch {
		case checked && r.Info == nil:
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.Wrap(true), s.Padding(12, 0)).Children(func() {
				line(app, sz, "update-unreachable", func() string {
					return fill("update.loadFailed", "error", i18n.T("update.unreachable"))
				}, func() s.Color { return app.Palette.Get().Error })
				pill(app, sz, "update-retry", func() string { return i18n.T("update.retry") }, false, nil, func() {
					m.Retry(i18n.LocalePeek())
				})
			})
		case checked && !r.Info.HasUpdate:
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
			runBlock(app, m, sz, run, restarting, r)
		}
	})
	// Apart from the run block, so status polls leave the notes alone.
	ui.Dynamic(func() {
		checked := m.Checked.Get()
		r := m.Reply.Get()
		hasUpdate := r.Info != nil && r.Info.HasUpdate
		if hasUpdate {
			ui.Text(fill("update.changesHeader", "from", r.Current, "to", r.Info.Latest)).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true), s.TextColor(muted(app)),
			)
		}
		switch {
		case len(r.Notes) > 0:
			opacity, blur := float32(1), float32(0)
			if !checked {
				opacity, blur = 0.5, 1.5
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(12), s.Opacity(opacity), s.Blur(blur)).Children(func() {
				notesRange(app, m, sz, r.Notes)
			})
		case !checked:
			skeleton(app, 4)
		case hasUpdate:
			line(app, sz, "update-nonotes", func() string { return i18n.T("update.notesUnavailable") }, muted(app))
		}
	})
}

const pulsePeriod = 1600 * time.Millisecond

// pulse is rove-ui's mark-pulse: full opacity down to 0.3 and back.
func pulse(p *ui.Painter) float32 {
	if p.ReduceMotion() {
		return 1
	}
	p.RepaintAfter(80 * time.Millisecond)
	phase := float64(p.Now().UnixMilli()%pulsePeriod.Milliseconds()) / float64(pulsePeriod.Milliseconds())
	return float32(0.65 + 0.35*math.Cos(2*math.Pi*phase))
}

func skeleton(app *state.App, rows int) {
	widths := [3]float32{60, 40, 50}
	ui.Column().Key("update-skeleton").Style(s.Width(s.Fill)).Children(func() {
		for i := range rows {
			ui.Row().Style(s.Width(s.Fill), s.Height(28), s.Align(s.Center)).Children(func() {
				ui.Box().Style(s.Width(s.Percent(widths[i%len(widths)])), s.Height(12)).
					Draw(func(p *ui.Painter, r ui.Rect) {
						p.Fill(r, app.Palette.Peek().Ink.Alpha(0.07*pulse(p)), 6)
					})
			})
		}
	})
}

func runBlock(app *state.App, m *Model, sz theme.TypeScale, run *runStatus, restarting bool, r checkReply) {
	step := installStep(run.Output)
	if run.Running {
		ui.Row().Style(s.Width(s.Fill), s.MaxWidth(360), s.Gap(4)).Children(func() {
			for i := range 3 {
				ui.Box().Style(s.Grow(1), s.Height(4)).Draw(func(p *ui.Painter, rect ui.Rect) {
					pal := app.Palette.Peek()
					color := pal.Line
					switch {
					case i < step:
						color = pal.Accent
					case i == step:
						color = pal.Accent.Alpha(pulse(p))
					}
					p.Fill(rect, color, 2)
				})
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
	ui.Text(text).Key("update-run-line").Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true), s.TextColor(color))
	if run.Output == "" {
		return
	}
	ui.Collapsible(fill("update.running", "command", run.Command), m.LogOpen, func() {
		ui.Text(run.Output).Key("update-output").Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.Wrap(true), s.Padding(8), s.Radius(6),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func pill(app *state.App, sz theme.TypeScale, key string, label func() string, primary bool, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(32), s.Padding(0, 16), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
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
