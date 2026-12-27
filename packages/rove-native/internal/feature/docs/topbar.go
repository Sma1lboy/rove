package docs

import (
	"fmt"
	"strings"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/feature/workspace"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/textdoc"
)

// sourceReason is why a text can only be edited as Markdown, or "".
func sourceReason(text string) string {
	if utf8.RuneCountInString(text) > renderedMaxChars {
		return "size"
	}
	bare := strings.ReplaceAll(text, "\r\n", "")
	crlf := len(bare) != len(text)
	cr, lf := strings.Contains(bare, "\r"), strings.Contains(bare, "\n")
	if cr || (crlf && lf) {
		return "lineEndings"
	}
	return ""
}

func (m *Model) sourceWhy(e *docEntry, st textdoc.State) string {
	key := fmt.Sprint(st.Outside, st.Phase, e.mode, m.markdownSource)
	if key != e.whyKey {
		e.whyKey, e.why = key, sourceReason(st.Text)
	}
	return e.why
}

func readOnlyDoc(st textdoc.State) bool { return st.Disk != nil && st.Disk.ReadOnly != "" }

// formatted reports whether the rich editor is what shows.
func (m *Model) formatted(e *docEntry) bool {
	st := e.td.State.Peek()
	return e.mode == "edit" && !m.markdownSource && st.Phase == textdoc.PhaseReady && !readOnlyDoc(st) && m.sourceWhy(e, st) == ""
}

func (m *Model) setMode(e *docEntry, target string) {
	if e.mode == target || (target == "edit" && readOnlyDoc(e.td.State.Peek())) {
		return
	}
	if e.mode == "edit" {
		e.td.SaveNow()
	}
	e.mode = target
	e.needFocus = target == "edit"
	e.bump()
	if target == "history" {
		m.loadHistory(e, true)
		m.scheduleHistory(e)
	}
}

func modeLabel(mode string) string {
	switch mode {
	case "edit":
		return tr("docs.modeEdit")
	case "history":
		return tr("docs.modeHistory")
	}
	return tr("docs.modeRead")
}

// backMode is the mode the bar's words button leads to, or "".
func (m *Model) backMode(e *docEntry) string {
	readOnly := readOnlyDoc(e.td.State.Peek())
	switch {
	case e.mode == "history" && !readOnly:
		return "edit"
	case e.mode == "history", e.mode == "edit" && m.sourceWhy(e, e.td.State.Peek()) != "size":
		return "read"
	case e.mode != "edit" && !readOnly:
		return "edit"
	}
	return ""
}

func (m *Model) modeMenu(app *state.App, e *docEntry) func(*ui.Menu) {
	return func(menu *ui.Menu) {
		st := e.td.State.Peek()
		long, readOnly := m.sourceWhy(e, st) == "size", readOnlyDoc(st)
		for _, mode := range []string{"read", "edit", "history"} {
			if (mode == "read" && long) || (mode == "edit" && readOnly) {
				continue
			}
			menu.Item(modeLabel(mode)).Checked(e.mode == mode || (e.mode == "" && mode == "read")).
				OnClick(func() { m.setMode(e, mode) })
		}
		if e.mode == "edit" && !readOnly && m.sourceWhy(e, st) == "" {
			menu.Separator()
			menu.Item(tr("rich.asMarkdown")).Checked(m.markdownSource).OnClick(func() {
				e.td.SaveNow()
				m.markdownSource = !m.markdownSource
				e.needFocus = true
				e.bump()
			})
		}
		if m.formatted(e) {
			menu.Separator()
			m.richView(e).PageMenu(menu)
		}
		if n := followingOn(e); hasFollowers(e) {
			menu.Separator()
			menu.Item(fill(tr("docFollow.count"), "count", fmt.Sprint(n))).OnClick(func() { m.openFollowers(e) })
		}
		menu.Separator()
		m.docMenu(menu, e.taskID, e.name, e.path())
	}
}

// docMenu is a document's own actions, in the bar and on its row.
func (m *Model) docMenu(menu *ui.Menu, taskID, name, path string) {
	menu.Item(tr("docs.mention")).OnClick(func() { m.addToMessage(taskID, path+" ", true, nil) })
	menu.Item(tr("docs.copyPath")).OnClick(func() { m.copyText(path, name) })
	menu.Separator()
	menu.Item(tr("docs.share")).OnClick(func() { m.openShareDialog(taskID, name) })
	menu.Item(tr("docs.export")).OnClick(func() { m.openExportDialog(taskID, name) })
	menu.Item(tr("docs.download")).OnClick(func() { m.downloadDoc(taskID, name) })
	menu.Separator()
	menu.Item(tr("docs.rename")).OnClick(func() { m.openRenameDialog(taskID, name) })
	menu.Separator()
	menu.Item(tr("docs.delete")).Danger().OnClick(func() { m.removeDoc(taskID, name) })
}

func (m *Model) openFollowers(e *docEntry) {
	e.followsOpen.Set(true)
	m.loadFollows(e, true)
}

func docTopBar(app *state.App, m *Model, e *docEntry) {
	box := ui.Column().Style(s.Width(s.Fill), s.NoShrink(true))
	box.Children(func() {
		size := box.Size()
		ui.DynamicOn(func() string {
			e.rev.Get()
			st := e.td.State.Get()
			_, tone := e.shell.Note()
			table := false
			if m.formatted(e) {
				table = m.richView(e).InTable()
			}
			return fmt.Sprint(e.mode, m.markdownSource, st.Phase, readOnlyDoc(st), m.sourceWhy(e, st), tone,
				size.Get().Width >= editorui.DocRoomy, size.Get().Width >= editorui.DocFits, table, followingOn(e), hasFollowers(e))
		}, func(string) {
			ui.Untrack(func() bool { docPills(app, m, e, size.Peek().Width); return true })
		})
	})
}

func docPills(app *state.App, m *Model, e *docEntry, width float32) {
	roomy, fits := width >= editorui.DocRoomy, width >= editorui.DocFits
	ready := e.td.State.Peek().Phase == textdoc.PhaseReady
	gone := e.td.State.Peek().Phase == textdoc.PhaseGone
	if !ready || gone {
		return
	}
	words := func(key string) func() string { return func() string { return tr(key) } }
	_, tone := e.shell.Note()
	lead := func() {
		editorui.Pill(func() {
			editorui.DocTool(app, editorui.Tool{Key: "doc-mode", Icon: "file", Chevron: true,
				Label: words("docs.mode"), Menu: m.modeMenu(app, e)})
		})
		if back := m.backMode(e); back != "" {
			editorui.Pill(func() {
				label := func() string { return modeLabel(back) }
				editorui.DocTool(app, editorui.Tool{Key: "doc-back", Label: label, Text: label,
					Click: func() { m.setMode(e, back) }})
			})
		}
		if m.formatted(e) {
			m.richView(e).Tools(roomy)
		}
	}
	trail := func() {
		if e.mode == "edit" && tone == "" && roomy {
			editorui.Pill(func() {
				ui.Row().Style(s.Padding(0, 11)).Children(func() { e.shell.SaveNote() })
			})
		}
		notes := e.mode != "history" && !readOnlyDoc(e.td.State.Peek())
		if (notes && fits) || roomy {
			editorui.Pill(func() {
				if notes {
					editorui.DocTool(app, editorui.Tool{Key: "doc-note", Icon: "message", Label: words("docNotes.actionTitle"),
						Click: func() { openNoteForm(app, m, e) }})
				}
				if !roomy {
					return
				}
				editorui.DocTool(app, editorui.Tool{Key: "doc-quote", Icon: "send", Label: words("docs.mention"),
					Click: func() { m.quoteSelection(e) }})
				if hasFollowers(e) {
					count := func() string { return fmt.Sprint(followingOn(e)) }
					editorui.DocTool(app, editorui.Tool{Key: "doc-followers", Icon: "eye", Text: count,
						Label: func() string { return fill(tr("docFollow.count"), "count", count()) },
						Click: func() { m.openFollowers(e) }})
				}
			})
		}
		if roomy {
			editorui.Pill(func() {
				editorui.DocTool(app, editorui.Tool{Key: "doc-share", Icon: "share-arrow", Label: words("docs.share"),
					Text: words("docs.shareShort"), Click: func() { m.openShareDialog(e.taskID, e.name) }})
			})
		}
	}
	editorui.DocTop(lead, trail)
	if tone != "" {
		ui.Row().Style(s.Width(s.Fill), s.Padding(2, 12, 4, 12), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("alert-triangle").Style(s.Width(13), s.Height(13), s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
			e.shell.SaveNote().Style(s.SingleLine(false))
		})
	}
}

// quoteSelection adds the selected passage to the session's message, or the
// document's path when nothing is selected.
func (m *Model) quoteSelection(e *docEntry) {
	text, from, to, ok := selectedPassage(e)
	if !ok {
		m.addToMessage(e.taskID, e.path()+" ", true, nil)
		return
	}
	tab := workspace.CurrentTab(m.app, e.taskID)
	engine, _ := workspace.EngineTab(m.app, m.registry, e.taskID)
	m.addToMessage(e.taskID, passageQuote(e.path(), text, from, to), false, func() {
		if tab != "" && tab == engine {
			m.followFor(e, DocSession{TaskID: e.taskID, TabID: tab}, "quoted")
		}
	})
}

// path is where the document is on disk, once it was read.
func (e *docEntry) path() string {
	if disk := e.td.State.Peek().Disk; disk != nil && disk.Path != "" {
		return disk.Path
	}
	return e.name
}
