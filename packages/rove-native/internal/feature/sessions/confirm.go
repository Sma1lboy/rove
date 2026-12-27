package sessions

import (
	"rove-native/internal/kit"
	"sync"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type confirmReq struct {
	title     string
	body      string
	ok        string
	danger    bool
	secondary string
	run       func(secondary bool) error
	chosen    func(value string) error
	escalate  func(err error, secondary bool) *confirmReq
	errText   func(err error) string
	choices   []choice
}

type choice struct {
	label string
	value string
}

type confirmState struct {
	open   *ui.Signal[bool]
	req    *ui.Signal[*confirmReq]
	busy   *ui.Signal[bool]
	err    *ui.Signal[string]
	picked string
}

var confirms sync.Map

func confirmFor(app *state.App) *confirmState {
	if v, ok := confirms.Load(app); ok {
		return v.(*confirmState)
	}
	v, _ := confirms.LoadOrStore(app, &confirmState{
		open: ui.NewSignal(false), req: ui.NewSignal[*confirmReq](nil),
		busy: ui.NewSignal(false), err: ui.NewSignal(""),
	})
	return v.(*confirmState)
}

func ask(app *state.App, req confirmReq) {
	d := confirmFor(app)
	d.req.Set(&req)
	d.busy.Set(false)
	d.err.Set("")
	d.open.Set(true)
}

func (d *confirmState) submit(app *state.App, secondary bool) {
	req := d.req.Peek()
	if req == nil || d.busy.Peek() {
		return
	}
	d.busy.Set(true)
	d.err.Set("")
	value := d.picked
	go func() {
		var err error
		if req.chosen != nil {
			err = req.chosen(value)
		} else {
			err = req.run(secondary)
		}
		app.Post(func() {
			current := d.req.Peek() == req && d.open.Peek()
			if err == nil {
				if current {
					d.open.Set(false)
				}
				return
			}
			text := kit.ErrorText(err)
			if req.errText != nil {
				text = req.errText(err)
			}
			if !current {
				toast(app, "error", text)
				return
			}
			d.busy.Set(false)
			if req.escalate != nil {
				if next := req.escalate(err, secondary); next != nil {
					ask(app, *next)
					return
				}
			}
			d.err.Set(text)
		})
	}()
}

func (d *confirmState) pick(app *state.App, value string) {
	if r := d.req.Peek(); r != nil {
		d.picked = value
		d.submit(app, false)
	}
}

func confirmDialog(app *state.App) {
	d := confirmFor(app)
	kit.Dialog(d.open, func(panel ui.Element) {
		title := func() string {
			if r := d.req.Get(); r != nil {
				return r.title
			}
			return ""
		}
		dialogPanel(app, panel, title)
		dialogHead(app, "confirm-close", title, func() { d.open.Set(false) })
		ui.Text(func() string {
			if r := d.req.Get(); r != nil {
				return r.body
			}
			return ""
		}).Style(
			s.FontSize(kit.Type(app).Body), s.Wrap(true), s.LineHeight(1.45), s.Width(s.Fill),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Dynamic(func() {
			r := d.req.Get()
			if r == nil || len(r.choices) == 0 {
				return
			}
			ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.MaxHeight(320), s.Overflow(s.Scroll)).Children(func() {
				for _, c := range r.choices {
					dialogButton(app, "choice:"+c.value, c.label, kit.Neutral, func() bool { return d.busy.Get() }, func() { d.pick(app, c.value) })
				}
			})
		})
		dialogError(app, d.err)
		ui.Dynamic(func() {
			r := d.req.Get()
			if r == nil {
				return
			}
			ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
				dialogButton(app, "confirm-cancel", i18n.T("kit.cancel"), kit.Neutral, nil, func() { d.open.Set(false) })
				busy := func() bool { return d.busy.Get() }
				if r.secondary != "" {
					dialogButton(app, "confirm-secondary", kit.Capitalize(r.secondary), kit.Neutral, busy, func() { d.submit(app, true) })
				}
				if r.ok == "" {
					return
				}
				tone := kit.Primary
				if r.danger {
					tone = kit.Danger
				}
				dialogButton(app, "confirm-ok", kit.Capitalize(r.ok), tone, busy, func() { d.submit(app, false) })
			})
		})
	})
}
