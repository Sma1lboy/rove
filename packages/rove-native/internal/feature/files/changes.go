package files

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func changesBody(app *state.App, m *Model, sess *session) {
	ui.Watch(sess.scope.Get, func(v, _ int) { m.scopeChanged(sess, v) })
	ui.Watch(sess.ws.Get, func(v, _ bool) { m.wsChanged(sess, v) })
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Padding(0, 4, 4, 0),
	).Children(func() {
		ui.Show(func() bool { sess.rev.Get(); return !sess.diffNotRepo }, func() {
			changesToolbar(app, m, sess)
		}, func() {})
		ui.Show(func() bool { sess.rev.Get(); return sess.diffNotRepo }, func() {
			placeholderLine(app, func() string { return i18n.T("files.noRepo") })
		}, func() {
			ui.Show(func() bool {
				sess.rev.Get()
				return !sess.diffLoaded && sess.diffErr == ""
			}, func() {
				pendingRows(app, 12, 20, 4, 12, 0, 12)
			}, func() {
				ui.Show(func() bool { sess.rev.Get(); return !sess.diffLoaded }, func() {
					errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, sess.diffErr) },
						func() { m.loadDiffFiles(sess, true) }, "changes-retry", 12, 8, 12, 8, true)
				}, func() {
					changesLoaded(app, m, sess)
				})
			})
		})
	})
}

func changesToolbar(app *state.App, m *Model, sess *session) {
	ui.DynamicOn(func() string {
		sess.rev.Get()
		return fmt.Sprintf("%s|%d|%s|%s", i18n.Current(), sess.scope.Get(), sess.base, sess.diffSig)
	}, func(_ string) {
		list := changedFiles(sess.diffRows, sess.scope.Peek())
		added, deleted := 0, 0
		for _, f := range list {
			added += f.added
			deleted += f.deleted
		}
		ui.Column().Style(s.Width(s.Fill), s.Padding(8, 8, 0, 8), s.Gap(4)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(12)).Children(func() {
				scopeMenu(app, sess)
				wsButton(app, sess)
				ui.Box().Style(s.Grow(1))
			})
			if len(list) > 0 {
				ui.Row().Style(s.Width(s.Fill), s.Height(28), s.Align(s.Center), s.Gap(8)).Children(func() {
					factLine(app, true, func() string {
						if len(list) == 1 {
							return fmt.Sprintf(i18n.Peek("files.totalsOne"), added, deleted)
						}
						return fmt.Sprintf(i18n.Peek("files.totals"), len(list), added, deleted)
					})
					ui.Box().Style(s.Grow(1))
					if len(list) > 1 {
						iconButton(app, "file-next", "files.nextFile", "changes-next", func() { m.nextChanged(sess) })
					}
				})
			}
		})
	})
}

func scopeMenu(app *state.App, sess *session) ui.Element {
	type option struct {
		value int
		key   string
	}
	options := []option{
		{scopeAll, "files.scopeAll"},
		{scopeWorking, "files.scopeWorking"},
		{scopeCommitted, "files.scopeCommitted"},
	}
	if sess.base == "" {
		options = []option{{scopeWorking, "files.scopeWorking"}}
	}
	shown := ""
	matches := false
	for _, opt := range options {
		if opt.value == sess.scope.Peek() {
			shown = i18n.Peek(opt.key)
			matches = true
		}
	}
	if !matches {
		shown = i18n.Peek(options[0].key)
	}
	label := shown
	if sess.base != "" && shown != "" {
		label = fmt.Sprintf(i18n.Peek("files.scopeMenu"), sess.base, shown)
	}
	btn := ui.PopoverMenuButton(label, func(menu *ui.Menu) {
		for _, opt := range options {
			choice := opt
			menu.Item(i18n.Peek(choice.key)).Checked(sess.scope.Peek() == choice.value).OnClick(func() {
				sess.scope.Set(choice.value)
			})
		}
	}, ui.PopoverMenuButtonOptions{
		Item: s.Of(s.Padding(4, 8), s.Radius(8)),
	}).Key("changes-scope").
		Tooltip(label).
		Style(append(controlAttrs(app, 32, 16), s.MaxWidth(248))...)
	return btn
}

func wsButton(app *state.App, sess *session) ui.Element {
	attrs := controlAttrs(app, 32, 16)
	attrs = append(attrs,
		s.Opacity(func() float32 {
			if sess.ws.Get() {
				return 1
			}
			return 0.6
		}),
		s.Underline(func() bool { return sess.ws.Get() }),
	)
	return ui.Button(i18n.Peek("files.ignoreWs")).
		Key("changes-ignore-ws").
		Tooltip(func() string { return i18n.T("files.ignoreWsHint") }).
		OnClick(func() { sess.ws.Set(!sess.ws.Peek()) }).
		Style(attrs...)
}

func changesLoaded(app *state.App, m *Model, sess *session) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { sess.rev.Get(); return sess.diffErr != "" }, func() {
			errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, sess.diffErr) },
				func() { m.loadDiffFiles(sess, true) }, "changes-retry", 12, 8, 12, 8, true)
		}, func() {})
		ui.Show(func() bool {
			sess.rev.Get()
			return len(changedFiles(sess.diffRows, sess.scope.Peek())) == 0
		}, func() {
			placeholderLine(app, func() string { return i18n.T("files.emptyDiff") })
		}, func() {
			changedList(app, m, sess)
			diffPane(app, m, sess)
		})
	})
}

func changedList(app *state.App, m *Model, sess *session) {
	ui.List(func() []changedFile {
		sess.rev.Get()
		return changedFiles(sess.diffRows, sess.scope.Peek())
	}, func(f changedFile) string { return f.path }, func(f changedFile, _ ui.ListRow) {
		changedRowView(app, m, sess, f)
	}).RowHeight(28).Overscan(4).
		Label(func() string { return i18n.T("files.changesListLabel") }).
		Style(s.Width(s.Fill), s.MaxHeight(210))
}

func changedRowView(app *state.App, m *Model, sess *session, f changedFile) {
	hovered := ui.NewSignal(false)
	ui.Row().Style(
		s.Height(28), s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Padding(0, 12),
		s.BorderWidth(1, 0, 0, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			sess.rev.Get()
			if sess.chosen == f.path {
				return p.Inset
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).
		Key("change:" + f.path).
		Role(ui.RoleButton).
		Label(f.path).
		OnClick(func() { m.selectChosen(sess, f.path) }).
		Children(func() {
			ui.Text(f.path).Style(
				s.Font("monospace"), s.FontSize(12), s.FontWeight(s.Semibold),
				s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if f.added > 0 || f.deleted > 0 {
				ui.Row().Style(s.NoShrink(true), s.Gap(8), s.Align(s.Center)).Children(func() {
					if f.added > 0 {
						ui.Text(fmt.Sprintf("+%d", f.added)).Style(
							s.FontSize(12),
							s.TextColor(func() s.Color { return app.Palette.Get().DiffAdded }),
						)
					}
					if f.deleted > 0 {
						ui.Text(fmt.Sprintf("−%d", f.deleted)).Style(
							s.FontSize(12),
							s.TextColor(func() s.Color { return app.Palette.Get().DiffRemoved }),
						)
					}
				})
			}
		})
}

func diffPane(app *state.App, m *Model, sess *session) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { sess.rev.Get(); return sess.chosen != "" }, func() {
			ui.Show(func() bool { sess.rev.Get(); return sess.diff.hasData && sess.diff.refErr != "" }, func() {
				errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, sess.diff.refErr) },
					nil, "", 8, 8, 8, 8, false)
			}, func() {})
			diffBody(app, m, sess)
		}, func() {})
	})
}

func diffBody(app *state.App, m *Model, sess *session) {
	ui.Show(func() bool {
		sess.rev.Get()
		return !sess.diff.hasData && sess.diff.errMsg == ""
	}, func() {
		pendingRows(app, 12, 20, 4, 12, 0, 12)
	}, func() {
		ui.Show(func() bool { sess.rev.Get(); return !sess.diff.hasData }, func() {
			errorRow(app, func() string { sess.rev.Get(); return sess.diff.errMsg },
				nil, "", 12, 8, 12, 8, false)
		}, func() {
			diffDynamic(app, m, sess)
		})
	})
}

func diffDynamic(app *state.App, m *Model, sess *session) {
	ui.DynamicOn(func() string {
		sess.rev.Get()
		d := &sess.diff
		switch d.kind {
		case "diff":
			return fmt.Sprintf("diff|%s|%s", d.path, d.diffHash)
		case "code":
			return "code|" + d.path
		default:
			return "note|" + d.path + "|" + d.kind
		}
	}, func(key string) {
		d := &sess.diff
		switch {
		case strings.HasPrefix(key, "diff|"):
			if d.diffState != nil {
				editor.DiffView(d.diffState).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
			}
		case strings.HasPrefix(key, "code|"):
			if d.codeState != nil {
				editor.View(d.codeState).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
			}
		default:
			msg := func() string {
				sess.rev.Get()
				switch d.kind {
				case "binary":
					return i18n.T("files.binary")
				case "patch-note":
					return noteText(d.note)
				case "error":
					if d.text != "" {
						return d.text
					}
					return i18n.T("files.noContent")
				case "empty":
					return i18n.T("files.emptyDiff")
				default:
					return i18n.T("files.noContent")
				}
			}
			if d.kind == "error" {
				errorRow(app, msg, nil, "", 12, 8, 12, 8, false)
				return
			}
			placeholderLine(app, msg)
		}
	})
}
