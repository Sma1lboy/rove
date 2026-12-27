package docs

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/textdoc"
	"rove-native/internal/theme"
)

const renderedMaxChars = 500_000

func panelView(app *state.App, m *Model) {
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
	ui.OnCleanup(func() {
		if id := app.Selected.Peek(); id != "" {
			m.closeDocPanel(id)
		}
	})
	ui.Watch(app.Palette.Get, func(_, _ theme.Palette) {
		if c := ui.Current(); c != nil {
			m.ctx = c
		}
	})
	ui.Watch(app.Selected.Get, func(id, _ string) {
		m.activeTitle.Set(m.titleFor(id))
	})
	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill),
		s.Background(editorui.DocPaper),
	).Children(func() {
		ui.DynamicOn(func() string {
			return app.Selected.Get() + "\x00" + m.activeTitle.Get()
		}, func(key string) {
			id := app.Selected.Peek()
			name := m.active[id]
			if id == "" || name == "" {
				editorui.PlaceholderLine(app, func() string { return tr("docs.pick") })
				return
			}
			m.docPanel(app, id, m.entryFor(id, name))
		})
	})
}

func (m *Model) docPanel(app *state.App, taskID string, e *docEntry) {
	ui.OnCleanup(func() {
		e.td.SetVisible(false)
		m.leave(e)
	})
	e.showing = true
	e.td.SetVisible(true)
	e.shell.Ctx = m.ctx
	m.scheduleFollows(e)
	if e.mode == "history" {
		m.scheduleHistory(e)
	}
	ui.AfterFrame(func() {
		if !e.follows.loaded && !e.follows.loading && !e.follows.failed {
			m.loadFollows(e, false)
		}
		if !e.history.loaded && !e.history.loading && !e.history.failed && e.mode == "history" {
			m.loadHistory(e, false)
		}
	})
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		docTopBar(app, m, e)
		e.shell.ConflictBar()
		ui.DynamicOn(func() string {
			e.rev.Get()
			return fmt.Sprintf("%s|%v", e.mode, m.markdownSource)
		}, func(key string) {
			switch e.mode {
			case "history":
				historyView(app, m, e)
			case "edit":
				editBody(app, m, e)
			default:
				readBody(app, m, e)
			}
		})
		notesBarView(app, m, e)
	})
	followersDialog(app, m, e)
	renameDocDialog(app, m)
	exportDocDialog(app, m)
	shareDocDialog(app, m)
	e.shell.CompareDialog()
}

func docMarkdownOptions(app *state.App) *markdown.Options {
	pals := app.Palettes.Peek()
	return &markdown.Options{Theme: theme.MarkdownTheme(pals.Light, pals.Dark)}
}

func readBody(app *state.App, m *Model, e *docEntry) {
	ui.Show(func() bool {
		st := e.td.State.Get()
		return st.Phase == textdoc.PhaseLoading && st.Disk == nil
	}, func() {
		editorui.PendingRows(app, 8, 8, 12, 8, 12)
	}, func() {
		ui.Show(func() bool {
			st := e.td.State.Get()
			return st.Phase == textdoc.PhaseFailed
		}, func() {
			editorui.ErrorRow(app, func() string {
				st := e.td.State.Get()
				return fill(tr("artifact.failed"), "error", st.Error)
			}, func() { e.td.ReadAgain() }, "doc-read-retry", 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool {
				st := e.td.State.Get()
				return st.Phase == textdoc.PhaseGone
			}, func() {
				goneDocView(app, m, e)
			}, func() {
				ui.Show(func() bool {
					st := e.td.State.Get()
					return st.Disk != nil && st.Disk.ReadOnly != ""
				}, func() {
					editorui.PlaceholderLine(app, func() string {
						st := e.td.State.Get()
						if st.Disk != nil && st.Disk.ReadOnly == "too-large" {
							return tr("docs.tooLarge")
						}
						return tr("docs.notText")
					})
				}, func() {
					readText(app, m, e)
				})
			})
		})
	})
}

// readText is the rendered document in the editor's column.
func readText(app *state.App, m *Model, e *docEntry) {
	scroll := ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Background(editorui.DocPaper))
	scroll.Children(func() {
		size := scroll.Size()
		column := ui.Column().Selectable().Style(s.Width(s.Fill), s.Dynamic(func() s.Attr {
			pad := editorui.Gutter(size.Get().Width)
			return s.Padding(14, pad, 96, pad)
		}))
		e.readView = column
		column.Children(func() {
			ui.Show(func() bool {
				return strings.TrimSpace(e.td.State.Get().Text) == ""
			}, func() {
				editorui.PlaceholderLine(app, func() string { return tr("docs.blank") })
			}, func() {
				ui.Dynamic(func() {
					app.Palette.Get()
					noted := &ui.TextHighlight{
						Terms: func() []string {
							e.noteRev.Get()
							e.td.State.Get()
							return strings.Split(strings.Join(m.noted(e), "\n"), "\n")
						},
						Color: s.Palette.Accent.Alpha(0.14),
					}
					markdown.View(func() string {
						return strings.TrimPrefix(e.td.State.Get().Text, "\ufeff")
					}, m.linkedOptions(app, e)).Style(s.Width(s.Fill)).HighlightText(noted)
				})
			})
		})
	})
}

func editBody(app *state.App, m *Model, e *docEntry) {
	sz := kit.Type(app)
	ui.Show(func() bool {
		st := e.td.State.Get()
		if st.Phase == textdoc.PhaseLoading && st.Disk == nil {
			return true
		}
		return st.Disk != nil && st.Disk.ReadOnly != ""
	}, func() {
		ui.Show(func() bool {
			st := e.td.State.Get()
			return st.Disk != nil && st.Disk.ReadOnly != ""
		}, func() {
			ui.Show(func() bool {
				st := e.td.State.Get()
				return st.Disk != nil && st.Disk.ReadOnly == "too-large"
			}, func() {
				editorui.PlaceholderLine(app, func() string { return tr("docs.tooLarge") })
			}, func() {
				editorui.PlaceholderLine(app, func() string { return tr("docs.notText") })
			})
		}, func() {
			editorui.PendingRows(app, 8, 8, 12, 8, 12)
		})
	}, func() {
		ui.Show(func() bool {
			st := e.td.State.Get()
			return st.Phase == textdoc.PhaseFailed
		}, func() {
			editorui.ErrorRow(app, func() string {
				st := e.td.State.Get()
				return fill(tr("artifact.failed"), "error", st.Error)
			}, func() { e.td.ReadAgain() }, "doc-edit-retry", 8, 12, 8, 12)
		}, func() {
			ui.Show(func() bool {
				st := e.td.State.Get()
				return st.Phase == textdoc.PhaseGone
			}, func() {
				goneDocView(app, m, e)
			}, func() {
				srcOnly := func() string { return m.sourceWhy(e, e.td.State.Get()) }
				ui.Show(func() bool { return srcOnly() != "" }, func() {
					ui.Text(func() string {
						why := srcOnly()
						if why == "" {
							why = "size"
						}
						return tr("rich.sourceOnly." + why)
					}).Style(
						s.Width(s.Fill), s.Padding(4, 12), s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}, func() {})
				ui.Show(func() bool {
					e.sourceShown = m.markdownSource || srcOnly() != ""
					return e.sourceShown
				}, func() {
					sv := m.sourceView(e)
					ui.AfterFrame(func() {
						if e.needFocus {
							e.needFocus = false
							sv.Focus()
						}
					})
					ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
						sv.Element(false, func() { e.td.SaveNow() }).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
					})
				}, func() {
					m.richView(e).Element(false)
				})
			})
		})
	})
}

func selectedPassage(e *docEntry) (text string, fromLine, toLine int, ok bool) {
	switch {
	case e.mode == "edit" && e.src != nil && (e.rich == nil || e.sourceShown):
		return e.src.Selection()
	case e.mode == "edit" && e.rich != nil:
		// The rich editor counts its own paragraphs; a note names source lines.
		if text, at, _, ok := e.rich.Selected(); ok {
			from, to := linesAt(e.td.State.Peek().Text, strings.Split(text, "\n"), at-1)
			return text, from, to, true
		}
	case e.mode != "history" && e.readView.Valid():
		var parts []string
		for _, t := range e.readView.SelectedTexts() {
			rs := []rune(t.Text)
			parts = append(parts, string(rs[min(t.Start, len(rs)):min(t.End, len(rs))]))
		}
		text = strings.TrimSpace(strings.Join(parts, "\n"))
		if text == "" {
			return "", 0, 0, false
		}
		fromLine, toLine = linesAt(e.td.State.Peek().Text, parts, 0)
		return text, fromLine, toLine, true
	}
	return "", 0, 0, false
}

// linesAt finds the source lines rendered parts came from, by their words; a
// part whose words the Markdown interrupts is matched on its first word.
func linesAt(doc string, parts []string, after int) (from, to int) {
	lines := strings.Split(doc, "\n")
	find := func(part string, after int) int {
		words := strings.Fields(part)
		if len(words) == 0 {
			return after
		}
		for _, needle := range []string{strings.TrimSpace(part), words[0]} {
			for i := after; i < len(lines); i++ {
				if strings.Contains(lines[i], needle) {
					return i
				}
			}
		}
		return after
	}
	first := find(parts[0], min(max(after, 0), len(lines)-1))
	return first + 1, find(parts[len(parts)-1], first) + 1
}

func passageQuote(name, text string, from, to int) string {
	label := ""
	if from == to {
		label = fill(trPeek("docNotes.line"), "line", fmt.Sprint(from))
	} else {
		label = fillMap(trPeek("docNotes.lines"), map[string]string{"from": fmt.Sprint(from), "to": fmt.Sprint(to)})
	}
	return name + " · " + label + "\n" + replyQuote(text)
}
