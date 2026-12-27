package editorui

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/textdoc"
)

type Shell struct {
	App         *state.App
	Doc         *textdoc.TextDoc
	Name        string
	Ctx         *ui.Context
	CompareOpen *ui.Signal[bool]
	CompareDisk *ui.Signal[string]
	CompareMine *ui.Signal[string]
}

func NewShell(app *state.App, doc *textdoc.TextDoc, name string) *Shell {
	return &Shell{
		App: app, Doc: doc, Name: name,
		CompareOpen: ui.NewSignal(false),
		CompareDisk: ui.NewSignal(""),
		CompareMine: ui.NewSignal(""),
	}
}

func (sh *Shell) context() *ui.Context {
	if sh.Ctx == nil {
		sh.Ctx = ui.Current()
	}
	return sh.Ctx
}

func (sh *Shell) Toast(message string) {
	if c := sh.context(); c != nil {
		kit.Toast(c, "", message)
	}
}

func (sh *Shell) ToastAction(message, label string, action func()) {
	if c := sh.context(); c != nil {
		kit.ToastAction(c, "", message, label, action)
	}
}

func (sh *Shell) noteText(st textdoc.State) (string, string) {
	if st.Phase != textdoc.PhaseReady {
		return "", ""
	}
	if st.Disk != nil && st.Disk.ReadOnly != "" && st.Conflict == nil {
		return "", ""
	}
	if st.Unstored && sh.Doc.Unsaved() {
		return trPeek("editor.unstored"), "error"
	}
	if st.Conflict != nil && st.Error == "" {
		return "", ""
	}
	if st.Error != "" {
		key := "editor.failed"
		if st.Conflict != nil || st.Refused {
			key = "editor.notSaved"
		}
		return fillKey(key, "error", st.Error), "error"
	}
	if st.Held {
		return trPeek("editor.held"), "held"
	}
	if sh.Doc.Unsaved() {
		return trPeek("editor.saving"), ""
	}
	return trPeek("editor.saved"), ""
}

func fillKey(key, name, value string) string {
	msg := trPeek(key)
	out := make([]rune, 0, len(msg))
	rs := []rune(msg)
	for i := 0; i < len(rs); i++ {
		if rs[i] == '{' {
			j := i + 1
			for j < len(rs) && rs[j] != '}' {
				j++
			}
			if j < len(rs) {
				word := string(rs[i+1 : j])
				if word == name {
					out = append(out, []rune(value)...)
					i = j
					continue
				}
			}
		}
		out = append(out, rs[i])
	}
	return string(out)
}

func (sh *Shell) SaveNote() ui.Element {
	sz := typeScale(sh.App)
	return ui.Text(func() string {
		text, _ := sh.noteText(sh.Doc.State.Get())
		return text
	}).Style(
		s.FontSize(sz.Meta), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
		s.TextColor(func() s.Color {
			_, tone := sh.noteText(sh.Doc.State.Get())
			if tone == "error" {
				return errorInk(sh.App)
			}
			if tone == "held" {
				p := sh.App.Palette.Get()
				return p.Warning.Mix(p.Ink, 0.15)
			}
			return sh.App.Palette.Get().Subtle
		}),
	)
}

func (sh *Shell) ConflictBar() {
	sz := typeScale(sh.App)
	cur := func() textdoc.State { return sh.Doc.State.Get() }
	ui.Show(func() bool { return cur().Conflict != nil }, func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Padding(8, 12), s.Gap(6),
			s.BorderWidth(1, 0, 1, 0),
			s.BorderColor(func() s.Color { return sh.App.Palette.Get().Line }),
			s.Background(func() s.Color { return sh.App.Palette.Get().Inset }),
		).Children(func() {
			ui.Text(func() string {
				st := cur()
				if st.Conflict == nil {
					return ""
				}
				key := "editor.conflict"
				if st.Conflict.Disk == nil {
					key = "editor.conflictGone"
				}
				msg := tr(key)
				if st.Conflict.Kept != "" {
					msg += " " + fillKey("editor.keptCopy", "path", st.Conflict.Kept)
				}
				return msg
			}).Style(s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return sh.App.Palette.Get().Ink }))
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Show(func() bool {
					st := cur()
					return st.Conflict != nil && st.Conflict.Disk != nil && st.Conflict.Disk.ReadOnly == ""
				}, func() {
					kit.Button(sh.App, kit.ButtonProps{Key: "doc-conflict-compare", Label: func() string { return tr("editor.compare") }, Height: 26, OnClick: func() {
						st := cur()
						if st.Conflict == nil || st.Conflict.Disk == nil {
							return
						}
						sh.CompareDisk.Set(st.Conflict.Disk.Text)
						sh.CompareMine.Set(st.Text)
						sh.CompareOpen.Set(true)
					}})
				}, func() {})
				kit.Button(sh.App, kit.ButtonProps{Key: "doc-conflict-reload", Label: func() string {
					if cur().Conflict != nil && cur().Conflict.Disk == nil {
						return tr("editor.discard")
					}
					return tr("editor.reload")
				}, Height: 26, OnClick: func() {
					before := sh.Doc.Reload()
					if before != nil {
						sh.ToastAction(trPeek("editor.reloaded"), trPeek("editor.undo"), func() { sh.Doc.UndoReload(before) })
					}
				}})
				ui.Show(func() bool {
					st := cur()
					return st.Conflict != nil && (st.Conflict.Disk == nil || st.Conflict.Disk.ReadOnly == "")
				}, func() {
					kit.Button(sh.App, kit.ButtonProps{Key: "doc-conflict-overwrite", Label: func() string {
						if cur().Conflict != nil && cur().Conflict.Disk == nil {
							return tr("editor.recreate")
						}
						return tr("editor.overwrite")
					}, Tone: kit.Primary, Height: 26, OnClick: func() { sh.Doc.Overwrite() }})
				}, func() {})
				ui.Show(func() bool {
					st := cur()
					return st.Conflict != nil && st.Conflict.Disk != nil && st.Conflict.Disk.ReadOnly == ""
				}, func() {
					btn := kit.Button(sh.App, kit.ButtonProps{Key: "doc-conflict-keep", Label: func() string { return tr("editor.keep") }, Height: 26, OnClick: func() { sh.Doc.KeepMine() }})
					btn.Tooltip(func() string { return tr("editor.keepHint") })
				}, func() {})
			})
		})
	}, func() {})
}

func (sh *Shell) CompareDialog() {
	sz := typeScale(sh.App)
	kit.Dialog(sh.CompareOpen, func(panel ui.Element) {
		panel.Style(s.Width(680), s.MaxWidth(s.Percent(92)), s.MaxHeight(s.Percent(80)), s.Padding(16), s.Gap(10))
		ui.Text(func() string { return fillKey("editor.compareTitle", "name", sh.Name) }).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Bold),
			s.TextColor(func() s.Color { return sh.App.Palette.Get().Ink }),
		)
		ui.Text(func() string { return tr("editor.compareLegend") }).Style(
			s.FontSize(sz.Meta), s.TextColor(func() s.Color { return sh.App.Palette.Get().Muted }),
		)
		lines := SimpleDiff(sh.CompareDisk.Peek(), sh.CompareMine.Peek())
		if lines == nil {
			placeholderLine(sh.App, func() string { return tr("editor.tooDifferent") })
			return
		}
		ui.ScrollView().Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0)).Children(func() {
			ui.Column().Style(s.Width(s.Fill)).Children(func() {
				PatchView(sh.App, lines)
			})
		})
	})
}

// Note is the save state's words and its tone: "error", "held" or none.
func (sh *Shell) Note() (string, string) { return sh.noteText(sh.Doc.State.Get()) }
