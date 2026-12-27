package sessions

import (
	"rove-native/internal/kit"
	"strconv"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type fieldNote struct {
	ID     *int   `json:"id"`
	At     string `json:"at"`
	Author string `json:"author"`
	Text   string `json:"text"`
}

type notesView struct {
	repo    string
	loading bool
	err     string
	notes   []fieldNote
}

type notesState struct {
	open *ui.Signal[bool]
	view *ui.Signal[*notesView]
}

var notePanels sync.Map

func notesFor(app *state.App) *notesState {
	if v, ok := notePanels.Load(app); ok {
		return v.(*notesState)
	}
	v, _ := notePanels.LoadOrStore(app, &notesState{open: ui.NewSignal(false), view: ui.NewSignal(&notesView{})})
	return v.(*notesState)
}

func openNotes(app *state.App, repo string) {
	d := notesFor(app)
	d.view.Set(&notesView{repo: repo, loading: true})
	d.open.Set(true)
	d.load(app, repo)
}

func (d *notesState) load(app *state.App, repo string) {
	go func() {
		var reply struct {
			Notes []fieldNote `json:"notes"`
		}
		err := kit.Call(app, 15*time.Second, "notes.list", map[string]any{"repo": repo}, &reply)
		app.Post(func() {
			if d.view.Peek().repo != repo {
				return
			}
			next := &notesView{repo: repo, notes: reply.Notes}
			if err != nil {
				next.err = kit.ErrorText(err)
			}
			d.view.Set(next)
		})
	}()
}

func noteTime(at string) string {
	t, err := time.Parse(time.RFC3339, at)
	if err != nil {
		return at
	}
	return t.Local().Format("01-02 15:04")
}

func notesDialog(app *state.App) {
	d := notesFor(app)
	kit.Dialog(d.open, func(panel ui.Element) {
		title := func() string { return i18n.T("sessions.fieldNotes") }
		dialogPanel(app, panel, title)
		dialogHead(app, "notes-close", title, func() { d.open.Set(false) })
		muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
		ui.Dynamic(func() {
			v := d.view.Get()
			sz := kit.Type(app)
			ui.Text(v.repo).Style(s.FontSize(sz.Meta), s.Wrap(true), s.Width(s.Fill), muted)
			switch {
			case v.loading:
				return
			case v.err != "":
				ui.Text(v.err).Role(ui.RoleAlert).Style(s.FontSize(sz.Meta), s.Wrap(true), s.Width(s.Fill),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }))
				dialogButton(app, "notes-retry", i18n.T("kit.retry"), kit.Neutral, nil, func() { openNotes(app, v.repo) })
			case len(v.notes) == 0:
				ui.Text(func() string { return i18n.T("sessions.fieldNotesEmpty") }).Style(s.FontSize(sz.Body), s.Wrap(true), s.Width(s.Fill), muted)
			default:
				ui.Column().Style(s.Width(s.Fill), s.MaxHeight(360), s.Overflow(s.Scroll), s.Gap(12)).Children(func() {
					for i, n := range v.notes {
						ui.Row().Key("note:"+strconv.Itoa(i)).Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
							ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
								head := strings.Trim(noteTime(n.At)+" · "+n.Author, " ·")
								ui.Text(head).Style(s.FontSize(sz.Meta), muted)
								ui.Text(n.Text).Style(s.FontSize(sz.Body), s.Wrap(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
							})
							if n.ID != nil {
								dialogButton(app, "note-delete:"+strconv.Itoa(*n.ID), i18n.T("sessions.delete"), kit.Neutral, nil, func() {
									d.confirmDelete(app, v.repo, n)
								})
							}
						})
					}
				})
			}
		})
	})
}

func (d *notesState) confirmDelete(app *state.App, repo string, n fieldNote) {
	ask(app, confirmReq{
		title: i18n.Peek("sessions.noteDeleteTitle"), body: fill("sessions.noteDeleteBody", "text", n.Text),
		ok: i18n.Peek("sessions.delete"), danger: true,
		run: func(bool) error {
			if err := kit.Call(app, 20*time.Second, "notes.delete", map[string]any{"repo": repo, "id": *n.ID}, nil); err != nil {
				return err
			}
			app.Post(func() { d.load(app, repo) })
			return nil
		},
	})
}
