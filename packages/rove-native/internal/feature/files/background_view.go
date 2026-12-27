package files

import (
	"rove-native/internal/kit"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func paneToggle(app *state.App, key, titleKey string, open func() bool, toggle func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.ButtonBase().
		Key(key).
		Role(ui.RoleButton).
		Label(func() string { return i18n.T(titleKey) }).
		Expanded(open).
		OnHover(hovered.Set).
		OnClick(toggle).
		Style(
			s.Grow(1), s.Height(28), s.Radius(8), s.Padding(0, 0, 0, 6), s.Gap(8),
			s.Align(s.Center), s.Justify(s.Start), s.Cursor(s.CursorPointer),
		).
		Children(func() {
			disclosure(app, open)
			ui.Text(func() string { return i18n.T(titleKey) }).Style(
				s.FontSize(kit.Type(app).Meta), s.SingleLine(true),
				s.TextColor(func() s.Color {
					if hovered.Get() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}),
			)
		})
}

func backgroundView(app *state.App, m *Model, sess *session) {
	bg := sess.background
	m.mountBackground(sess)
	ui.OnCleanup(func() { m.unmountBackground(sess) })
	ui.Show(func() bool { return len(bg.rows.Get()) > 0 }, func() {
		ui.Column().Style(s.Width(s.Fill), s.NoShrink(true), s.Padding(0, 0, 8, 0)).Children(func() {
			ui.Row().Style(s.Height(28), s.Width(s.Fill), s.Padding(0, 7, 0, 0), s.Align(s.Center)).Children(func() {
				paneToggle(app, "files-background", "files.background.title", bg.listed.Get,
					func() { m.toggleBackgroundList(sess) })
			})
			ui.Show(bg.listed.Get, func() {
				ui.For(func() []string {
					rows := bg.rows.Get()
					ids := make([]string, len(rows))
					for i, r := range rows {
						ids[i] = r.ID
					}
					return ids
				}, func(id string) string { return id }, func(id string) {
					backgroundRowView(app, m, sess, id)
				})
			}, func() {})
		})
	}, func() {})
}

func backgroundMark(app *state.App, status string) {
	icon, tone := "minus", func(p theme.Palette) s.Color { return p.Muted }
	switch status {
	case "running":
		pulse := ui.Keyframes([]ui.Keyframe{
			{At: 0, Value: 1},
			{At: 800 * time.Millisecond, Value: 0.3, Ease: ui.EaseInOut},
			{At: 1600 * time.Millisecond, Value: 1, Ease: ui.EaseInOut},
		}, ui.KeyframeOptions{Repeat: ui.RepeatForever})
		ui.Box().Style(
			s.Width(7), s.Height(7), s.Radius(99), ui.LiveOpacity(pulse),
			s.Background(func() s.Color { return toneColor(app.Palette.Get(), toneWarning) }),
		)
		return
	case "completed":
		icon, tone = "check", func(p theme.Palette) s.Color { return toneColor(p, toneSuccess) }
	case "failed":
		icon, tone = "x", func(p theme.Palette) s.Color { return toneColor(p, toneAttention) }
	}
	fileIcon(icon).Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return tone(app.Palette.Get()) }))
}

func backgroundRowView(app *state.App, m *Model, sess *session, id string) {
	bg := sess.background
	sz := kit.Type(app)
	row := func() backgroundRow { return findBackground(bg.rows.Get(), id) }
	command := func() string { return row().Command }
	open := func() bool { return bg.open.Get()[id] }
	hovered := ui.NewSignal(false)
	ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Height(24), s.Radius(8), s.Align(s.Center),
			s.Background(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).OnHover(hovered.Set).Children(func() {
			ui.ButtonBase().
				Key("background:"+id).
				Role(ui.RoleButton).
				Label(command).
				Tooltip(command).
				Expanded(open).
				OnClick(func() { m.toggleBackground(sess, id) }).
				Style(
					s.Grow(1), s.MinWidth(0), s.Height(24), s.Padding(0, 7, 0, 6), s.Gap(8),
					s.Align(s.Center), s.Justify(s.Start), s.Cursor(s.CursorPointer),
				).
				Children(func() {
					ui.Box().Style(s.Width(14), s.Height(14), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
						ui.DynamicOn(func() string { return row().Status }, func(status string) { backgroundMark(app, status) })
					})
					ui.Row().Style(s.Grow(1), s.MinWidth(s.Percent(45)), s.Gap(6), s.Align(s.Center)).Children(func() {
						ui.Text(command).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.MinWidth(0), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						disclosure(app, open)
					})
					ui.Text(func() string { return backgroundTiming(row(), bg.now.Get()) }).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.MinWidth(0), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			ui.Show(func() bool { return row().running() }, func() {
				iconButton(app, "stop-circle", "files.background.stop", "background-stop:"+id,
					func() { m.stopBackground(sess, id) }).
					Disabled(func() bool { return bg.stopping.Get()[id] })
			}, func() {})
		})
		ui.Show(open, func() { backgroundLog(app, bg, id) }, func() {})
	})
}

func backgroundLog(app *state.App, bg *backgroundPane, id string) {
	sz := kit.Type(app)
	line := func(text func() string, color func(theme.Palette) s.Color) ui.Element {
		return ui.Text(text).Style(
			s.Width(s.Fill), s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
		)
	}
	muted := func(p theme.Palette) s.Color { return p.Muted }
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 7, 4, 28)).Children(func() {
		ui.ScrollView().FollowEnd().Style(
			s.Width(s.Fill), s.MaxHeight(160), s.Padding(6, 8), s.Radius(6), s.BorderWidth(1),
			s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			ui.DynamicOn(func() string {
				out, ok := bg.output.Get()[id]
				switch {
				case !ok:
					return "pending"
				case out.Text == "":
					return "empty"
				}
				return "text"
			}, func(kind string) {
				switch kind {
				case "pending":
					pendingRows(app, 2, 16, 0, 0, 0, 0)
				case "empty":
					line(func() string { return i18n.T("files.background.noOutput") }, muted)
				default:
					ui.Show(func() bool { return bg.output.Get()[id].Truncated }, func() {
						line(func() string { return "…" }, func(p theme.Palette) s.Color { return p.Subtle })
					}, func() {})
					line(func() string { return bg.output.Get()[id].Text }, muted).Selectable()
				}
			})
		})
	})
}
