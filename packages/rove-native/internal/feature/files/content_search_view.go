package files

import (
	"fmt"
	"strconv"
	"strings"
	"unicode/utf16"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func searchHead(app *state.App, m *Model, sess *session) *ui.TextInputElement {
	var input *ui.TextInputElement
	ui.Watch(sess.query.Get, func(q, _ string) {
		if q != sess.find.typed {
			m.askSearch(sess, searchTyping, false, false)
		}
	})
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 8, 0), s.NoShrink(true)).Children(func() {
		input = searchInput(app, sess.query, "files-search", "files.searchLabel", "files.searchPlaceholder", nil,
			func() bool {
				if sess.find.focusTree != nil {
					sess.find.focusTree()
				}
				return true
			},
			func(k ui.TextKey) bool {
				if k.Mods != 0 || sess.query.Peek() == "" {
					return false
				}
				switch k.Key {
				case ui.KeyDown:
					m.moveResult(sess, 1)
				case ui.KeyUp:
					m.moveResult(sess, -1)
				case ui.KeyEnter:
					m.enterResult(sess)
				default:
					return false
				}
				return true
			})
		ui.Show(func() bool { return sess.query.Get() != "" }, func() {
			searchOptionsRow(app, m, sess)
			searchStatusRow(app, m, sess)
		}, func() {})
	})
	return input
}

func pill(app *state.App, key string, label func() string, on func() bool, onclick func(), lead func()) {
	sz := typeScale(app)
	hover := ui.NewSignal(false)
	ink := func() s.Color {
		if on() {
			return app.Palette.Get().Ink
		}
		return app.Palette.Get().Muted
	}
	ui.ButtonBase().Key(key).Role(ui.RoleButton).Label(label).OnHover(hover.Set).OnClick(onclick).
		Style(
			s.Height(22), s.Padding(0, 8), s.Radius(6), s.NoShrink(true), s.MaxWidth(s.Percent(100)),
			s.Align(s.Center), s.Gap(4), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				p := app.Palette.Get()
				if on() {
					return p.AccentSoft
				}
				if hover.Get() {
					return p.Hover
				}
				return s.Transparent
			}),
		).Children(func() {
		if lead != nil {
			lead()
		}
		ui.Text(label).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(ink))
	})
}

func searchOptionsRow(app *state.App, m *Model, sess *session) {
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 7, 0, 7), s.Gap(8), s.Align(s.Center), s.Wrap(true),
	).Children(func() {
		option := func(key, label string, on func() bool) {
			pill(app, "search-opt-"+key, func() string { return i18n.T(label) }, on,
				func() { m.toggleContentOption(sess, key) }, nil)
		}
		option("case", "files.searchCase", func() bool { sess.rev.Get(); return sess.contentCase })
		option("word", "files.searchWord", func() bool { sess.rev.Get(); return sess.contentWord })
		option("regex", "files.searchRegex", func() bool { sess.rev.Get(); return sess.contentRegex })
		pill(app, "search-session", func() string {
			sess.rev.Get()
			dir := sess.find.dir
			if dir == "" {
				return i18n.T("files.searchThisSession")
			}
			if base, _ := splitPath(strings.TrimSuffix(dir, "/")); base != "" {
				return base
			}
			return dir
		}, func() bool { sess.rev.Get(); return sess.find.dir != "" },
			func() { m.openQuick(sess, true) },
			func() {
				icons.Icon("folder").Style(s.Width(12), s.Height(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			})
	})
}

func searchStatusRow(app *state.App, m *Model, sess *session) {
	sz := typeScale(app)
	link := func(key, label string, onclick func()) {
		ui.ButtonBase().Key(key).Role(ui.RoleButton).
			Label(func() string { return i18n.T(label) }).
			OnClick(onclick).
			Style(s.NoShrink(true), s.Cursor(s.CursorPointer)).
			Children(func() {
				ui.Text(func() string { return i18n.T(label) }).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
				)
			})
	}
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Padding(2, 0, 0, 7)).Children(func() {
		ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(func() string { sess.rev.Get(); return contentSearchStatus(sess) }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
			ui.Show(func() bool { sess.rev.Get(); return sess.contentRunning }, func() {
				link("files-search-stop", "files.searchStop", func() { m.stopSearch(sess) })
			}, func() {})
			ui.Show(func() bool { sess.rev.Get(); return sess.contentErr != "" && sess.contentEnd != nil }, func() {
				link("files-search-again", "files.searchAgain", func() { m.askSearch(sess, 0, false, false) })
			}, func() {})
		})
		ui.Show(func() bool { sess.rev.Get(); return len(sess.contentHits) > 1 }, func() {
			ui.DynamicOn(func() bool { sess.rev.Get(); return allResultsFolded(sess) }, func(folded bool) {
				icon, label := "fold", "files.searchFoldAll"
				if folded {
					icon, label = "unfold", "files.searchUnfoldAll"
				}
				iconButton(app, icon, label, "search-fold", func() { m.foldResults(sess) })
			})
		}, func() {})
		iconButton(app, "file-search", "files.quickOpenTitle", "search-quick-open", func() { m.openQuick(sess, false) })
	})
}

func searchList(app *state.App, m *Model, sess *session) {
	ui.Show(func() bool { sess.rev.Get(); return sess.contentErr != "" && sess.contentEnd == nil }, func() {
		errorRow(app, func() string { sess.rev.Get(); return couldNotRead(app, sess.contentErr) },
			func() { m.askSearch(sess, 0, false, false) }, "files-search-retry", 12, 7, 12, 30, true)
	}, func() {
		ui.Show(func() bool {
			sess.rev.Get()
			return len(sess.contentHits) == 0 && sess.contentRunning
		}, func() {
			pendingRows(app, 6, 24, 0, 7, 0, 30)
		}, func() {
			resultsList(app, m, sess)
		})
	})
}

func resultsList(app *state.App, m *Model, sess *session) {
	var box ui.Element
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Opacity(func() float32 {
			sess.rev.Get()
			if sess.find.stale {
				return 0.5
			}
			return 1
		}),
	).Focusable().Ref(&box).OnKey(func(k ui.KeyEvent) bool {
		if k.Mods != 0 {
			return false
		}
		switch k.Key {
		case ui.KeyDown:
			m.moveResult(sess, 1)
		case ui.KeyUp:
			m.moveResult(sess, -1)
		case ui.KeyEnter:
			m.takeResult(sess, false)
		case ui.KeyEscape:
			sess.query.Set("")
			if sess.find.focusTree != nil {
				sess.find.focusTree()
			}
		default:
			return false
		}
		return true
	}).Children(func() {
		sess.find.list = ui.List(func() []contentRow {
			sess.rev.Get()
			return contentRows(sess)
		}, func(r contentRow) string {
			return r.kind + ":" + r.path + ":" + strconv.Itoa(r.hit.Line)
		}, func(r contentRow, row ui.ListRow) {
			focus := func() {
				for i, other := range contentRows(sess) {
					if other.kind == r.kind && other.path == r.path && other.hit.Line == r.hit.Line {
						sess.find.cursor = i
						break
					}
				}
				if box.Valid() {
					box.Focus()
				}
			}
			switch r.kind {
			case "file":
				contentFileRow(app, m, sess, r, focus)
			case "hit":
				contentHitRow(app, m, sess, r, focus)
			default:
				hintRow(app, func() string { return fmt.Sprintf(i18n.T("files.searchMore"), formatCount(r.count)) })
			}
		}).RowHeight(28).Overscan(8).
			Label(func() string { return i18n.T("files.searchListLabel") })
		sess.find.list.Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
	})
}

func isCursor(sess *session, r contentRow) bool {
	sess.rev.Get()
	rows := contentRows(sess)
	if sess.find.cursor >= len(rows) {
		return false
	}
	at := rows[sess.find.cursor]
	return at.kind == r.kind && at.path == r.path && at.hit.Line == r.hit.Line
}

func resultMenu(m *Model, menu *ui.Menu, sess *session, path string) {
	full := resultPath(sess, path)
	name, _ := splitPath(full)
	m.treeRowMenu(menu, sess, treeRow{path: full, name: name})
}

func contentFileRow(app *state.App, m *Model, sess *session, r contentRow, focus func()) {
	sz := typeScale(app)
	name, dir := splitPath(r.path)
	hoverRow(app, func() bool { return isCursor(sess, r) }).
		Style(s.Height(28), s.Gap(6), s.Padding(0, 7, 0, 0)).
		Key("searchfile:" + r.path).
		Role(ui.RoleButton).
		Label(r.path).
		Tooltip(r.path).
		Expanded(!r.closed).
		OnClick(func() {
			focus()
			m.toggleResultFile(sess, r.path)
		}).
		PopoverMenu(func(menu *ui.Menu) { resultMenu(m, menu, sess, r.path) }).
		Children(func() {
			disclosure(app, func() bool { sess.rev.Get(); return !sess.contentClosed[r.path] })
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(name).Style(
					s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(dir).Style(
					s.FontSize(sz.Meta), s.SingleLine(true), s.MinWidth(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
			ui.Text(formatCount(r.count)).Style(
				s.FontSize(sz.Meta), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
}

func contentHitRow(app *state.App, m *Model, sess *session, r contentRow, focus func()) {
	sz := typeScale(app)
	hoverRow(app, func() bool { return isCursor(sess, r) }).
		Style(s.Height(28), s.Gap(8), s.Padding(0, 7, 0, 20)).
		Key(fmt.Sprintf("searchhit:%s:%d", r.path, r.hit.Line)).
		Role(ui.RoleButton).
		Label(fmt.Sprintf("%s:%d", r.path, r.hit.Line)).
		OnClick(func() {
			focus()
			m.openFileAtLine(sess, resultPath(sess, r.path), r.hit.Line)
		}).
		PopoverMenu(func(menu *ui.Menu) { resultMenu(m, menu, sess, r.path) }).
		Children(func() {
			contentHitText(app, r.hit)
			ui.Text(strconv.Itoa(r.hit.Line)).Style(
				s.NoShrink(true), s.Font(theme.MonoFont), s.FontSize(sz.Mono),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
}

const (
	hitRoom  = 48
	hitLead  = 24
	hitUnits = 200
)

func unitWidth(units []uint16) int {
	n := 0
	for _, u := range units {
		switch {
		case u >= 0xDC00 && u <= 0xDFFF:
		case u >= 0x2E80:
			n += 2
		default:
			n++
		}
	}
	return n
}

func hitWindow(hit searchHit) ([]uint16, [][2]int) {
	units := utf16.Encode([]rune(hit.Text))
	clamp := func(i int) int { return max(0, min(i, len(units))) }
	indent := clamp(len(utf16.Encode([]rune(hit.Text))) - len(utf16.Encode([]rune(strings.TrimLeft(hit.Text, " \t")))))
	first, last := 0, 0
	if len(hit.Ranges) > 0 {
		first, last = clamp(hit.Ranges[0][0]), clamp(hit.Ranges[0][1])
	}
	spare := hitRoom - unitWidth(units[first:max(first, last)])
	from := min(indent, first)
	if unitWidth(units[min(indent, first):first]) > min(hitLead*2, spare) {
		from = clamp(first - max(0, min(hitLead, spare/3)))
	}
	if from > 0 && from < len(units) && units[from] >= 0xDC00 && units[from] <= 0xDFFF {
		from--
	}
	to := min(len(units), from+hitUnits)
	if to > from && to < len(units) && units[to-1] >= 0xD800 && units[to-1] <= 0xDBFF {
		to--
	}
	var dots []uint16
	if from > indent {
		dots = []uint16{'…'}
	}
	out := append(dots, units[from:to]...)
	ranges := make([][2]int, 0, len(hit.Ranges))
	for _, rg := range hit.Ranges {
		ranges = append(ranges, [2]int{rg[0] - from + len(dots), rg[1] - from + len(dots)})
	}
	return out, ranges
}

func contentHitText(app *state.App, hit searchHit) {
	ui.Row().Style(
		s.Grow(1), s.MinWidth(0), s.Align(s.Center), s.Overflow(s.Clip),
	).Children(func() {
		units, ranges := hitWindow(hit)
		at := 0
		for _, rg := range ranges {
			from, to := max(rg[0], at), min(rg[1], len(units))
			if from >= to {
				continue
			}
			appendHitSegment(app, string(utf16.Decode(units[at:from])), false)
			appendHitSegment(app, string(utf16.Decode(units[from:to])), true)
			at = to
		}
		appendHitSegment(app, string(utf16.Decode(units[at:])), false)
	})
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
