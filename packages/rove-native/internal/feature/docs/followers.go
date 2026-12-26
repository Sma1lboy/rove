package docs

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/state"
)

func hasFollowers(e *docEntry) bool {
	e.rev.Get()
	for _, session := range e.follows.sessions {
		if session.Follow != nil {
			return true
		}
	}
	return false
}

func followingOn(e *docEntry) int {
	e.rev.Get()
	count := 0
	for _, session := range e.follows.sessions {
		if session.Follow != nil && session.Follow.On {
			count++
		}
	}
	return count
}

func followAbout(session DocSession) string {
	if session.Follow == nil || !session.Follow.On {
		return tr("docFollow.off")
	}
	why := tr("docFollow.why." + session.Follow.Why)
	if session.Follow.Behind {
		why += " · " + tr("docFollow.behind")
	}
	return why
}

func followersDialog(app *state.App, m *Model, e *docEntry) {
	sz := editorui.TypeScale(app)
	ui.Dialog(e.followsOpen, func(panel ui.Element) {
		styleDialog(panel, 560)
		dialogHeading(app, func() string {
			return fill(tr("docFollow.title"), "name", e.name)
		})
		dialogHint(app, func() string { return tr("docFollow.hint") })
		ui.Show(func() bool {
			e.rev.Get()
			f := e.follows
			return !f.loaded && !f.failed
		}, func() {
			editorui.PendingRows(app, 3, 4, 0, 4, 0)
		}, func() {
			ui.Show(func() bool {
				e.rev.Get()
				f := e.follows
				return f.failed && !f.loaded
			}, func() {
				editorui.ErrorRow(app, func() string {
					e.rev.Get()
					return fill(tr("artifact.failed"), "error", e.follows.err)
				}, func() { m.loadFollows(e, true) }, "doc-follows-retry", 2, 0, 2, 0)
			}, func() {
				ui.Dynamic(func() {
					e.rev.Get()
					var rows []DocSession
					for _, session := range e.follows.sessions {
						if session.Follow != nil {
							rows = append(rows, session)
						}
					}
					if len(rows) == 0 {
						dialogHint(app, func() string { return tr("docFollow.empty") })
						return
					}
					ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(360)).Children(func() {
						ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
							for _, session := range rows {
								sess := session
								ui.Column().Style(
									s.Width(s.Fill), s.Padding(6, 8), s.Gap(4), s.Radius(8),
									s.BorderWidth(1),
									s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
								).Children(func() {
									ui.Text(sessionName(sess)).Style(
										s.FontSize(sz.Meta), s.FontWeight(s.Medium),
										s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
									)
									ui.Text(func() string { return followAbout(sess) }).Style(
										s.FontSize(sz.Meta),
										s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
									)
									ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true)).Children(func() {
										if sess.Follow != nil && sess.Follow.Behind {
											ui.Button(func() string { return tr("docFollow.tell") }).
												Key("doc-follow-tell:" + sess.TaskID + "::" + sess.TabID).
												OnClick(func() { m.tellFollower(e, sess) }).
												Style(editorui.ButtonStyle(app, 24)...)
										}
										label := "docFollow.start"
										if sess.Follow != nil && sess.Follow.On {
											label = "docFollow.stop"
										}
										ui.Button(func() string { return tr(label) }).
											Key("doc-follow-toggle:" + sess.TaskID + "::" + sess.TabID).
											OnClick(func() { m.toggleFollow(e, sess) }).
											Style(editorui.ButtonStyle(app, 24)...)
									})
								})
							}
						})
					})
				})
			})
		})
	})
}
