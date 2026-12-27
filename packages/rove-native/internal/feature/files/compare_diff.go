package files

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const compareMaxRows = 400

type compareRow struct {
	kind             byte
	text, path       string
	oldNo, newNo     int
	added, removed   int
	gutterless, note bool
}

func compareRows(reply *previewReply) []compareRow {
	note := func(text string) []compareRow { return []compareRow{{kind: 'm', text: text, note: true}} }
	switch reply.Kind {
	case "diff":
	case "code":
		var rows []compareRow
		for i, l := range strings.Split(strings.TrimRight(reply.Text, "\n"), "\n") {
			rows = append(rows, compareRow{kind: ' ', text: l, newNo: i + 1})
		}
		return rows
	case "binary":
		return note(i18n.Peek("files.binary"))
	case "empty":
		return note(i18n.Peek("files.emptyDiff"))
	case "error":
		return []compareRow{{kind: 'e', text: reply.Message, note: true}}
	case "patch-note":
		return note(noteTextPeek(reply.Note))
	default:
		return note(i18n.Peek("files.noContent"))
	}
	var rows []compareRow
	for _, b := range buildDocBlocks(reply.Text) {
		rows = append(rows, compareRow{kind: 'f', text: b.path, path: b.path, added: b.added, removed: b.removed})
		if !b.hasHunks {
			if b.note != nil {
				rows = append(rows, compareRow{kind: 'm', text: noteTextPeek(b.note), note: true})
			}
			continue
		}
		inHunk, at := false, 0
		for _, line := range strings.Split(strings.TrimSuffix(b.chunk, "\n"), "\n") {
			line = strings.TrimSuffix(line, "\r")
			switch {
			case strings.HasPrefix(line, "@@"):
				inHunk = true
				rows = append(rows, compareRow{kind: '@', text: line, gutterless: true})
			case !inHunk || line == "" || strings.HasPrefix(line, "\\"):
			case (line[0] == ' ' || line[0] == '+' || line[0] == '-') && at < len(b.gutter):
				g := b.gutter[at]
				at++
				rows = append(rows, compareRow{kind: g.kind, text: line[1:], oldNo: g.oldLine, newNo: g.newLine})
			}
		}
	}
	return rows
}

func compareDiffView(app *state.App, m *Model, taskID string, a *compareAttempt, offline bool) {
	d := a.diff
	if d == nil || (d.value == nil && offline) {
		return
	}
	scope := a.scope
	sz := kit.Type(app)
	if d.value == nil {
		if d.failed {
			compareRetry(app, m, d.err, "compare-retry-diff-"+taskID, d.reset)
		} else {
			pendingRows(app, 8, 20, 0, 0, 0, 0)
		}
		return
	}
	if a.rowsOf != d.value {
		a.rowsOf, a.rows = d.value, compareRows(d.value)
	}
	rows := a.rows
	more := len(rows) - compareMaxRows
	rows = rows[:min(len(rows), compareMaxRows)]
	ui.ScrollView().Key("compare-diff-"+taskID).Style(
		s.Width(s.Fill), s.Padding(4, 0),
		s.MaxHeight(func() float32 { return min(m.cmp.ctx.Size().Get().Height*0.6, 640) }),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			for i, row := range rows {
				compareDiffLine(app, m, taskID, scope, i, row, sz)
			}
			if more > 0 {
				kit.Button(app, kit.ButtonProps{Key: "compare-more-" + taskID, Label: func() string { return compareFill("files.compare.moreLines", "count", more) }, OnClick: func() { m.compareOpenDiff(taskID, ".", scope) }})
			}
		})
	})
}

func compareDiffLine(app *state.App, m *Model, taskID, scope string, i int, row compareRow, sz theme.TypeScale) {
	ink := func(pick func(theme.Palette) s.Color) s.Attr {
		return s.TextColor(func() s.Color { return pick(app.Palette.Get()) })
	}
	subtle := ink(func(p theme.Palette) s.Color { return p.Subtle })
	mono := []s.Attr{s.Font(theme.MonoFont), s.FontSize(sz.Mono)}
	switch {
	case row.kind == 'f':
		btn := ui.ButtonBase().Key("compare-file-"+taskID+"-"+strconv.Itoa(i)).
			Label(row.text).Tooltip(row.text).
			OnClick(func() { m.compareOpenDiff(taskID, row.path, scope) }).
			Style(s.Width(s.Fill), s.Padding(4, 12), s.Gap(8), s.Justify(s.Start), s.Cursor(s.CursorPointer),
				s.Hover(s.Background(s.Palette.SurfaceHover)))
		btn.Children(func() {
			ui.Text(row.text).Style(append(mono, s.Shrink(1), s.MinWidth(0), s.SingleLine(true), s.FontWeight(s.Semibold),
				ink(func(p theme.Palette) s.Color { return p.Ink }))...)
			if row.added > 0 {
				ui.Text("+" + strconv.Itoa(row.added)).Style(append(mono, ink(func(p theme.Palette) s.Color { return p.DiffAdded }))...)
			}
			if row.removed > 0 {
				ui.Text("−" + strconv.Itoa(row.removed)).Style(append(mono, ink(func(p theme.Palette) s.Color { return p.DiffRemoved }))...)
			}
		})
	case row.note:
		ui.Text(row.text).Style(s.Width(s.Fill), s.Padding(12, 8), s.FontSize(sz.Meta), s.Wrap(true),
			ink(func(p theme.Palette) s.Color {
				if row.kind == 'e' {
					return p.Error
				}
				return p.Subtle
			}))
	case row.gutterless:
		ui.Text(row.text).Style(append(mono, s.Width(s.Fill), s.Padding(0, 12), s.SingleLine(true), subtle)...)
	default:
		bg := func(p theme.Palette) s.Color {
			switch row.kind {
			case '+':
				return p.DiffAddedBg
			case '-':
				return p.DiffRemovedBg
			}
			return s.Transparent
		}
		fg := func(p theme.Palette) s.Color {
			switch row.kind {
			case '+':
				return p.DiffAdded
			case '-':
				return p.DiffRemoved
			}
			return p.Ink
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Padding(0, 12), s.Align(s.Start),
			s.Background(func() s.Color { return bg(app.Palette.Get()) })).Children(func() {
			for _, n := range [2]int{row.oldNo, row.newNo} {
				text := ""
				if n > 0 {
					text = strconv.Itoa(n)
				}
				ui.Text(text).Style(append(mono, s.Width(func() float32 { return sz.Mono() * 2.4 }), s.NoShrink(true), s.TextAlign(s.End), subtle)...)
			}
			sign := " "
			switch row.kind {
			case '+':
				sign = "+"
			case '-':
				sign = "−"
			}
			ui.Text(sign).Style(append(mono, s.Width(func() float32 { return sz.Mono() * 0.6 }), s.NoShrink(true), ink(fg))...)
			ui.Text(row.text).Selectable().Style(append(mono, s.Grow(1), s.MinWidth(0), s.Wrap(true), ink(fg))...)
		})
	}
}

func (m *Model) compareOpenDiff(taskID, path, scope string) {
	m.app.Select(taskID)
	sess := m.session(taskID)
	if scope == "branch" {
		sess.scope.Set(scopeCommitted)
	} else {
		sess.scope.Set(scopeWorking)
	}
	if path != "." {
		sess.locatePath = path
	}
	m.app.RightPanel.Set("changes")
	m.bump(sess)
}
