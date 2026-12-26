package artifacts

import (
	"fmt"
	"strconv"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type notebookView struct {
	app        *state.App
	ctx        *ui.Context
	taskID     string
	path       string
	loader     *fileLoader
	rev        *ui.Signal[int]
	book       *notebook
	line, col  int
	showAll    map[string]*ui.Signal[bool]
	paletteSeq int
	alive      bool
}

func notebookBody(app *state.App, ctx *ui.Context, taskID, path string) {
	v := &notebookView{
		app: app, ctx: ctx, taskID: taskID, path: path,
		rev:     ui.NewSignal(0),
		showAll: map[string]*ui.Signal[bool]{},
		alive:   true,
	}
	v.loader = newFileLoader(app, ctx, taskID, path)
	v.loader.onChange = v.bump
	v.loader.onParts = func(parts *fileParts) {
		goAsync(func() {
			text, _ := decodeBytes(parts.bytes, "auto")
			book := parseNotebook(text)
			if !parts.whole && len(book.cells) > 0 {
				book.fault = nil
			}
			line, col := 1, 1
			if book.fault != nil {
				line, col = jsonPlaceOf(text, book.fault.at)
			}
			postToUI(app, func() {
				if !v.alive {
					return
				}
				v.book, v.line, v.col = book, line, col
				v.showAll = map[string]*ui.Signal[bool]{}
				v.bump()
			})
		})
	}
	ui.OnCleanup(func() { v.alive = false })
	ui.WatchFunc(app.Palettes.Get, func(_, _ theme.Palettes) {
		if v.alive {
			v.paletteSeq++
			v.bump()
		}
	}, nil)
	v.loader.start()
	v.render()
}

func (v *notebookView) bump() { v.rev.Update(func(n int) int { return n + 1 }) }

func (v *notebookView) markdownTheme() *markdown.Theme {
	pals := v.app.Palettes.Peek()
	md := theme.MarkdownTheme(pals.Light, pals.Dark)
	md.FontSize = typeScale(v.app).Body()
	return md
}

func (v *notebookView) render() {
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MinWidth(0)).Children(func() {
		loadStates(v.app, v.loader, v.rev, "notebook", func() {
			loadNotice(v.app, v.loader, v.rev, "notebook.partly", "notebook")
			v.renderBook()
		})
	})
}

func (v *notebookView) renderBook() {
	app := v.app
	ui.DynamicOn(func() string {
		v.rev.Get()
		if v.book == nil {
			return ""
		}
		return fmt.Sprintf("%p|%d", v.book, v.paletteSeq)
	}, func(string) {
		book := v.book
		if book == nil {
			pendingRows(app, 8, 8, 12, 8, 12)
			return
		}
		place := []string{"line", itoa(v.line), "column", itoa(v.col)}
		nothing := ""
		switch {
		case book.problem == "json":
			nothing = fill(tr("notebook.broken"), place...)
		case book.problem == "shape":
			nothing = tr("notebook.shape")
		case len(book.cells) == 0:
			nothing = tr("notebook.empty")
		}
		if nothing != "" {
			placeholderLine(app, func() string { return nothing })
			return
		}
		if book.fault != nil {
			noteLine(app, func() string { return fill(tr("notebook.fault"), place...) })
		}
		ui.ScrollView().TrackScroll(keepScroll(fileKey(v.taskID, v.path))).
			Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(8, 12)).
			Children(func() {
				for i := range book.cells {
					v.renderCell(book, i)
				}
			})
	})
}

func (v *notebookView) renderCell(book *notebook, i int) {
	app := v.app
	sz := typeScale(app)
	cell := book.cells[i]
	ui.Row().Style(s.Width(s.Fill), s.Align(s.Start), s.Gap(8), s.Padding(8, 0), s.NoShrink(true)).Children(func() {
		count := ""
		if cell.kind == "code" {
			count = "[ ]"
			if cell.hasCount {
				count = "[" + itoa(cell.count) + "]"
			}
		}
		ui.Text(count).Style(
			s.Width(func() float32 { return 5 * monoPx(app) }), s.NoShrink(true), s.PaddingTop(8), s.TextAlign(s.End),
			s.Font(themeMono()), s.FontSize(sz.Mono), s.LineHeight(1.45),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(8)).Children(func() {
			if cell.kind == "markdown" {
				source := cell.source
				markdown.View(func() string { return source }, v.markdownOptions(cell.attachments))
			} else {
				v.renderCode(cell, "notebook-copy-"+strconv.Itoa(i))
			}
			for j, out := range cell.outputs {
				v.renderOutput(book, out, i, j)
			}
		})
	})
}

// renderCode is a code or raw cell; its copy button shows on hover.
func (v *notebookView) renderCode(cell nbCell, key string) {
	app := v.app
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	done := ui.NewSignal(false)
	ui.Box().OnHover(hovered.Set).Style(
		s.Width(s.Fill), s.MinWidth(0), s.Radius(4), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
	).Children(func() {
		ui.Box().Style(s.Width(s.Fill), s.Padding(8), s.Overflow(s.ScrollX)).Children(func() {
			ui.RichText(func() {
				if cell.kind == "raw" {
					ui.Spans([]ui.Span{{Text: cell.source}})
					return
				}
				ui.Spans(codeSpans(app.Palette.Peek(), cell.language, cell.source))
			}).Selectable().Style(
				s.Font(themeMono()), s.FontSize(sz.Mono), s.LineHeight(1.45), s.NoWrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		label := func() string { return tr("notebook.copyCode") }
		ui.ButtonBase().Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).OnClick(func() {
			if v.ctx == nil {
				return
			}
			v.ctx.WriteClipboard(cell.source)
			done.Set(true)
			v.ctx.After(1500*time.Millisecond, func() { done.Set(false) })
		}).Style(
			s.Position(s.Absolute), s.Top(2), s.Right(2), s.Width(24), s.Height(24), s.Radius(4),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.Opacity(func() float32 {
				if hovered.Get() || done.Get() {
					return 1
				}
				return 0
			}),
		).Children(func() {
			icon := func(name string) {
				icons.Icon(name).Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			}
			ui.Show(done.Get, func() { icon("check") }, func() { icon("copy") })
		})
	})
}

func (v *notebookView) renderOutput(book *notebook, out nbOutput, cell, at int) {
	app := v.app
	sz := typeScale(app)
	note := func(text string) {
		ui.Text(text).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
	}
	switch out.kind {
	case "text":
		v.renderText(out, itoa(cell)+":"+itoa(at))
	case "markdown":
		markdown.View(func() string { return out.text }, v.markdownOptions(book.cells[cell].attachments))
	case "image":
		v.picture(out, fill(tr("notebook.output"), "n", itoa(cell+1)))
	case "html":
		var setups []string
		if out.setups > 0 && out.setups <= len(book.setups) {
			setups = book.setups[:out.setups]
		}
		htmlOutput(app, out.html, setups)
	case "unknown":
		note(fill(tr("notebook.unknown"), "type", out.mime))
	}
}
