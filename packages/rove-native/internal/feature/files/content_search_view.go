package files

import (
	"fmt"
	"rove-native/internal/theme"
	"strconv"
	"strings"
	"unicode/utf16"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func searchList(app *state.App, m *Model, sess *session) {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool {
			sess.rev.Get()
			return sess.query.Get() == ""
		}, func() {
			ui.List(func() []string {
				sess.rev.Get()
				return sess.recent
			}, func(p string) string { return p }, func(p string, _ ui.ListRow) {
				recentRowView(app, m, sess, p)
			}).RowHeight(28).Overscan(6).
				Label(func() string { return i18n.T("files.recentLabel") }).
				Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
		}, func() {
			searchOptionsRow(app, m, sess)
			ui.Show(func() bool { sess.rev.Get(); return sess.contentErr != "" }, func() {
				errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, sess.contentErr) },
					func() { m.queryChanged(sess, sess.query.Peek()) }, "files-search-retry", 12, 7, 12, 30, true)
			}, func() {
				ui.Show(func() bool {
					sess.rev.Get()
					return len(sess.contentHits) == 0 && sess.contentRunning
				}, func() {
					pendingRows(app, 6, 24, 0, 7, 0, 30)
				}, func() {
					hintRow(app, func() string {
						sess.rev.Get()
						return contentSearchStatus(sess)
					})
					ui.Show(func() bool {
						sess.rev.Get()
						return len(contentRows(sess)) > 0
					}, func() {
						ui.List(func() []contentRow {
							sess.rev.Get()
							return contentRows(sess)
						}, func(r contentRow) string {
							if r.kind == "file" {
								return "f:" + r.path
							}
							return "h:" + r.path + ":" + strconv.Itoa(r.index)
						}, func(r contentRow, _ ui.ListRow) {
							if r.kind == "file" {
								contentFileRow(app, m, sess, r)
							} else {
								contentHitRow(app, m, sess, r)
							}
						}).RowHeight(28).Overscan(8).
							Label(func() string { return i18n.T("files.searchListLabel") }).
							Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
					}, func() {})
				})
			})
		})
	})
}

func searchOptionsRow(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(4, 7, 4, 30), s.Gap(6), s.Align(s.Center), s.Wrap(true),
	).Children(func() {
		for _, opt := range []struct {
			key   string
			label string
			on    func() bool
		}{
			{"case", "files.searchCase", func() bool { sess.rev.Get(); return sess.contentCase }},
			{"word", "files.searchWord", func() bool { sess.rev.Get(); return sess.contentWord }},
			{"regex", "files.searchRegex", func() bool { sess.rev.Get(); return sess.contentRegex }},
		} {
			opt := opt
			hover := ui.NewSignal(false)
			ui.ButtonBase().
				Key("search-opt-"+opt.key).
				Role(ui.RoleButton).
				Label(func() string { return i18n.T(opt.label) }).
				OnHover(hover.Set).
				OnClick(func() { m.toggleContentOption(sess, opt.key) }).
				Style(
					s.Height(22), s.Padding(0, 8), s.Radius(6), s.NoShrink(true),
					s.FontSize(sz.Meta), s.LineHeight(1.2), s.Cursor(s.CursorPointer),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if opt.on() {
							return p.AccentSoft
						}
						if hover.Get() {
							return p.Hover
						}
						return s.Transparent
					}),
					s.TextColor(func() s.Color {
						if opt.on() {
							return app.Palette.Get().Ink
						}
						return app.Palette.Get().Muted
					}),
				).
				Children(func() {
					ui.Text(func() string { return i18n.T(opt.label) }).Style(
						s.FontSize(sz.Meta), s.SingleLine(true),
						s.TextColor(func() s.Color {
							if opt.on() {
								return app.Palette.Get().Ink
							}
							return app.Palette.Get().Muted
						}),
					)
				})
		}
		ui.ButtonBase().
			Key("search-session").
			Role(ui.RoleButton).
			Label(func() string { return i18n.T("files.searchThisSession") }).
			OnClick(func() { m.queryChanged(sess, sess.query.Peek()) }).
			Style(s.Height(22), s.Padding(0, 8), s.Radius(6), s.NoShrink(true), s.Align(s.Center), s.Cursor(s.CursorPointer)).
			Children(func() {
				ui.Text(func() string { return i18n.T("files.searchThisSession") }).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		iconButton(app, "fold", "files.searchFoldAll", "search-fold", func() {
			if sess.contentClosed == nil {
				sess.contentClosed = map[string]bool{}
			}
			allClosed := len(sess.contentHits) > 0
			for _, f := range sess.contentHits {
				if !sess.contentClosed[f.Path] {
					allClosed = false
					break
				}
			}
			for _, f := range sess.contentHits {
				sess.contentClosed[f.Path] = !allClosed
			}
			m.bump(sess)
		})
		iconButton(app, "file-search", "files.searchByName", "search-name", func() {
			sess.nameMode = !sess.nameMode
			m.bump(sess)
		})
	})
}

func contentFileRow(app *state.App, m *Model, sess *session, r contentRow) {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	ui.Row().Style(
		s.Height(28), s.Width(s.Fill), s.Align(s.Center), s.Gap(6), s.Radius(8),
		s.Padding(0, 7, 0, 0), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hover.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hover.Set).
		Key("searchfile:" + r.path).
		Role(ui.RoleButton).
		Label(r.path).
		Expanded(func() bool { sess.rev.Get(); return !sess.contentClosed[r.path] }).
		OnClick(func() {
			if sess.contentClosed == nil {
				sess.contentClosed = map[string]bool{}
			}
			sess.contentClosed[r.path] = !sess.contentClosed[r.path]
			m.bump(sess)
		}).
		Children(func() {
			disclosure(app, func() bool { sess.rev.Get(); return !sess.contentClosed[r.path] })
			name, dir := splitPathName(r.path)
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Text(name).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if dir != "" {
					ui.Text(dir).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
			})
			ui.Text(strconv.Itoa(r.count)).Style(
				s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
}

func contentHitRow(app *state.App, m *Model, sess *session, r contentRow) {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	ui.Row().Style(
		s.Height(28), s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Radius(8),
		s.Padding(0, 7, 0, 27), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hover.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hover.Set).
		Key(fmt.Sprintf("searchhit:%s:%d", r.path, r.hit.Line)).
		Role(ui.RoleButton).
		Label(fmt.Sprintf("%s:%d", r.path, r.hit.Line)).
		OnClick(func() { m.openFileAtLine(sess, r.path, r.hit.Line) }).
		Children(func() {
			ui.Text(strconv.Itoa(r.hit.Line)).Style(
				s.Width(34), s.NoShrink(true), s.Font(theme.MonoFont), s.FontSize(sz.Mono),
				s.TextAlign(s.End),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			contentHitText(app, r.hit)
		})
}

const maxHitRunes = 44

func contentHitText(app *state.App, hit searchHit) ui.Element {
	row := ui.Row().Style(
		s.Grow(1), s.MinWidth(0), s.Align(s.Center), s.Overflow(s.Clip),
	)
	row.Children(func() {
		units := utf16.Encode([]rune(hit.Text))
		if len(units) > maxHitRunes {
			units = append(units[:maxHitRunes], '…')
		}
		at := 0
		for _, rg := range hit.Ranges {
			from, to := rg[0], rg[1]
			if from < at {
				from = at
			}
			if to > len(units) {
				to = len(units)
			}
			if from > to || from >= len(units) {
				continue
			}
			if from > at {
				appendHitSegment(app, string(utf16.Decode(units[at:from])), false)
			}
			appendHitSegment(app, string(utf16.Decode(units[from:to])), true)
			at = to
		}
		if at < len(units) {
			appendHitSegment(app, string(utf16.Decode(units[at:])), false)
		}
	})
	return row
}

func appendHitSegment(app *state.App, text string, marked bool) {
	sz := typeScale(app)
	if text == "" {
		return
	}
	ui.Text(text).Style(
		s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true), s.NoShrink(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.Background(func() s.Color {
			if marked {
				p := app.Palette.Get()
				return mixLab(p.AccentSoft, p.Accent, 0.22)
			}
			return s.Transparent
		}),
	)
}

func (m *Model) nameQueryChanged(s *session, q string) {
	s.nameSeq++
	seq := s.nameSeq
	if strings.TrimSpace(q) == "" {
		s.nameHits = nil
		m.bump(s)
		return
	}
	m.async(func() error {
		var reply findReply
		err := m.do("files.find", map[string]any{"taskId": s.id, "query": q}, &reply)
		if err != nil {
			return err
		}
		m.dispatch(func() {
			if s.nameSeq != seq {
				return
			}
			s.nameHits = reply.Hits
			m.bump(s)
		})
		return nil
	}, func(error) {})
}

func nameSearchList(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	ui.List(func() []findHit {
		sess.rev.Get()
		return sess.nameHits
	}, func(h findHit) string { return "searchname:" + h.Path }, func(h findHit, _ ui.ListRow) {
		hover := ui.NewSignal(false)
		ui.Row().Style(
			s.Height(28), s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.Radius(8),
			s.Padding(0, 8), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if hover.Get() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).OnHover(hover.Set).
			Key("searchname:" + h.Path).
			Role(ui.RoleButton).
			Label(h.Path).
			OnClick(func() { m.openFile(sess, h.Path) }).
			Children(func() {
				name, dir := splitPathName(h.Path)
				ui.Text(name).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
				if dir != "" {
					ui.Text(dir).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				}
			})
	}).RowHeight(28).Overscan(6).
		Label(func() string { return i18n.T("files.searchNameLabel") }).
		Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
}
