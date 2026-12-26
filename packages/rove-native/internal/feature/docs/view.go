package docs

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/editorui"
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
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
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
	})
	e.td.SetVisible(true)
	e.shell.Ctx = m.ctx
	m.scheduleFollows(e)
	if e.mode == "history" {
		m.scheduleHistory(e)
	}
	ui.AfterFrame(func() {
		if !e.follows.loaded && !e.follows.loading {
			m.loadFollows(e, false)
		}
		if !e.history.loaded && !e.history.loading && e.mode == "history" {
			m.loadHistory(e, false)
		}
	})
	ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		docTopBar(app, m, taskID, e, editorui.TypeScale(app))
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

func docTopBar(app *state.App, m *Model, taskID string, e *docEntry, sz theme.TypeScale) {
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(4, 8), s.Gap(4),
		s.BorderWidth(0, 0, 1, 0),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(2), s.Align(s.Center), s.Wrap(true)).Children(func() {
			modeButton := func(target, key string) {
				ui.Button(func() string { return tr(key) }).Key("doc-mode-" + target).
					OnClick(func() {
						if target == "edit" {
							st := e.td.State.Peek()
							if st.Disk != nil && st.Disk.ReadOnly != "" {
								return
							}
						}
						if e.mode == "edit" && target != "edit" {
							e.td.SaveNow()
						}
						e.mode = target
						if target == "edit" {
							e.needFocus = true
						}
						e.bump()
						if target == "history" {
							m.loadHistory(e, true)
							m.scheduleHistory(e)
						}
					}).Style(append(editorui.ButtonStyle(app, 26),
					s.Dynamic(func() s.Attr {
						e.rev.Get()
						if e.mode == target {
							return s.Background(s.Palette.Accent.Alpha(0.18))
						}
						return s.Attr{}
					}))...)
			}
			modeButton("read", "docs.modeRead")
			modeButton("edit", "docs.modeEdit")
			modeButton("history", "docs.modeHistory")
			ui.Show(func() bool { e.rev.Get(); return e.mode == "edit" }, func() {
				ui.Button(func() string {
					if m.markdownSource {
						return tr("editor.rich")
					}
					return tr("rich.asMarkdown")
				}).Key("doc-mode-markdown").
					OnClick(func() {
						m.markdownSource = !m.markdownSource
						e.td.SaveNow()
						e.needFocus = true
						e.bump()
					}).Style(editorui.ButtonStyle(app, 26)...)
				ui.Button(func() string { return tr("editor.save") }).Key("doc-save-now").
					OnClick(func() { e.td.SaveNow() }).Style(editorui.ButtonStyle(app, 26)...)
			}, func() {})
			ui.Box().Style(s.Grow(1))
			e.shell.SaveNote()
			ui.Show(func() bool { return hasFollowers(e) }, func() {
				ui.Button(func() string {
					return fill(tr("docFollow.count"), "count", fmt.Sprint(followingOn(e)))
				}).Key("doc-followers").
					OnClick(func() {
						e.followsOpen.Set(true)
						m.loadFollows(e, true)
					}).Style(editorui.ButtonStyle(app, 26)...)
			}, func() {})
			ui.Button(func() string { return tr("docNotes.action") }).Key("doc-note").
				Tooltip(func() string { return tr("docNotes.actionTitle") }).
				OnClick(func() {
					if _, _, _, ok := selectedPassage(e); !ok {
						m.notify(trPeek("docNotes.selectFirst"))
						return
					}
					openNoteForm(app, m, e)
				}).Style(editorui.ButtonStyle(app, 26)...)
			ui.Button(func() string { return tr("editor.quote") }).Key("doc-quote").
				OnClick(func() {
					text, from, to, ok := selectedPassage(e)
					if !ok {
						m.addToMessage(taskID, e.sourceName()+" ", true)
						return
					}
					quote := passageQuote(e.name, text, from, to)
					m.addToMessage(taskID, quote, false)
				}).Style(editorui.ButtonStyle(app, 26)...)
			ui.Button(func() string { return tr("docs.shareShort") }).Key("doc-share").
				OnClick(func() { m.openShareDialog(taskID, e.name) }).Style(editorui.ButtonStyle(app, 26)...)
			moreBtn := ui.Button(func() string { return "···" }).Key("doc-more").
				Tooltip(func() string { return tr("docs.moreActions") }).
				OnClick(func() { e.menuOpen.Set(!e.menuOpen.Peek()) }).
				Style(editorui.ButtonStyle(app, 26)...)
			ui.Popover(moreBtn, e.menuOpen, func(panel ui.Element) {
				panel.Style(s.Width(190), s.Padding(4))
				item := func(label func() string, key string, danger bool, run func()) {
					ui.Button(label).Key(key).OnClick(func() {
						e.menuOpen.Set(false)
						run()
					}).Style(
						s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Justify(s.Start), s.FontSize(sz.Meta),
						s.Background(s.Transparent), s.BorderWidth(0), s.Cursor(s.CursorPointer),
						s.TextColor(func() s.Color {
							if danger {
								return editorui.ErrorInk(app)
							}
							return app.Palette.Get().Ink
						}),
					)
				}
				item(func() string { return tr("docs.rename") }, "doc-more-rename", false, func() {
					m.openRenameDialog(taskID, e.name)
				})
				item(func() string { return tr("docs.copyPath") }, "doc-more-copy", false, func() {
					m.copyText(e.name, e.name)
				})
				item(func() string { return tr("docs.export") }, "doc-more-export", false, func() {
					m.openExportDialog(taskID, e.name)
				})
				item(func() string { return tr("docs.delete") }, "doc-more-delete", true, func() {
					m.removeDoc(taskID, e.name)
				})
			})
		})
	})
}

func (e *docEntry) sourceName() string { return e.name }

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
					ui.ScrollView().Style(
						s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(10, 14),
					).Children(func() {
						ui.Column().Style(s.Width(s.Fill)).Children(func() {
							ui.Show(func() bool {
								return strings.TrimSpace(e.td.State.Get().Text) == ""
							}, func() {
								editorui.PlaceholderLine(app, func() string { return tr("docs.blank") })
							}, func() {
								ui.Dynamic(func() {
									app.Palette.Get()
									markdown.View(func() string {
										return e.td.State.Get().Text
									}, docMarkdownOptions(app)).Style(s.Width(s.Fill))
								})
							})
						})
					})
				})
			})
		})
	})
}

func editBody(app *state.App, m *Model, e *docEntry) {
	sz := editorui.TypeScale(app)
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
				srcOnly := func() string {
					text := e.td.State.Get().Text
					if len(text) > renderedMaxChars {
						return "size"
					}
					crlf := strings.Contains(text, "\r\n")
					cr := strings.Contains(strings.ReplaceAll(text, "\r\n", ""), "\r")
					lf := strings.Contains(strings.ReplaceAll(text, "\r\n", ""), "\n")
					if (crlf && lf) || (crlf && cr) || (lf && cr) {
						return "lineEndings"
					}
					return ""
				}
				useSource := func() bool {
					return m.markdownSource || srcOnly() != ""
				}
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
				ui.Show(useSource, func() {
					sourceToolbar(app, m, e)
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
					rv := m.richView(e)
					rv.Toolbar(func() { e.td.SaveNow() })
					rv.FindBar()
					rv.Element(false).Style(s.Grow(1), s.Width(s.Fill), s.MinHeight(0))
				})
			})
		})
	})
}

func sourceToolbar(app *state.App, m *Model, e *docEntry) {
	tool := func(label func() string, tip func() string, key string, run func()) {
		ui.Button(label).Key(key).Tooltip(tip).OnClick(func() {
			run()
			e.bump()
		}).Style(editorui.ButtonStyle(app, 26)...)
	}
	ui.Row().Style(
		s.Width(s.Fill), s.Padding(4, 8), s.Gap(4), s.Align(s.Center), s.Wrap(true),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		tool(func() string { return tr("editor.findReplace") }, func() string { return tr("editor.findReplace") }, "doc-src-find", func() {
			m.sourceView(e).Find()
		})
		tool(func() string { return "#" }, func() string { return tr("rich.blocks.h1") }, "doc-src-h1", func() {
			m.sourceView(e).LinePrefix("# ")
		})
		tool(func() string { return "B" }, func() string { return tr("rich.bold") }, "doc-src-bold", func() {
			m.sourceView(e).Wrap("**", "**")
		})
		tool(func() string { return "I" }, func() string { return tr("rich.italic") }, "doc-src-italic", func() {
			m.sourceView(e).Wrap("*", "*")
		})
		tool(func() string { return "</>" }, func() string { return tr("rich.inlineCode") }, "doc-src-code", func() {
			m.sourceView(e).Wrap("`", "`")
		})
		tool(func() string { return "•" }, func() string { return tr("rich.blocks.bullets") }, "doc-src-bullet", func() {
			m.sourceView(e).LinePrefix("- ")
		})
		tool(func() string { return "❝" }, func() string { return tr("rich.blocks.quote") }, "doc-src-quote", func() {
			m.sourceView(e).LinePrefix("> ")
		})
		tool(func() string { return "↶" }, func() string { return tr("rich.undo") }, "doc-src-undo", func() {
			m.sourceView(e).Undo()
		})
		tool(func() string { return "↷" }, func() string { return tr("rich.redo") }, "doc-src-redo", func() {
			m.sourceView(e).Redo()
		})
	})
}

func selectedPassage(e *docEntry) (text string, fromLine, toLine int, ok bool) {
	if e.src != nil {
		if t, from, to, yes := e.src.Selection(); yes {
			return t, from, to, true
		}
	}
	if e.rich != nil {
		a, c := e.rich.RT.Selection()
		if a == c {
			return "", 0, 0, false
		}
		lo, hi := min(a, c), max(a, c)
		rs := []rune(e.rich.RT.Text().String())
		if hi > len(rs) {
			hi = len(rs)
		}
		if lo >= hi {
			return "", 0, 0, false
		}
		text := strings.TrimRight(string(rs[lo:hi]), "\n")
		if text == "" {
			return "", 0, 0, false
		}
		countLines := func(to int) int {
			n := 1
			for i := 0; i < to && i < len(rs); i++ {
				if rs[i] == '\n' {
					n++
				}
			}
			return n
		}
		fromLine = countLines(lo)
		toLine = countLines(hi - 1)
		return text, fromLine, toLine, true
	}
	return "", 0, 0, false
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
