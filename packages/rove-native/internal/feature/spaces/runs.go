package spaces

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/editorui"
	"rove-native/internal/kit"
	"rove-native/internal/theme"
)

const strayClick = 600 * time.Millisecond

var declined = json.RawMessage(`{"state":"declined"}`)

type jobView struct {
	ID     string `json:"id"`
	Label  string `json:"label"`
	Params map[string]struct {
		Type  string `json:"type"`
		Label string `json:"label"`
	} `json:"params"`
}

type runReply struct {
	State    string          `json:"state"`
	Job      jobView         `json:"job"`
	Prompt   string          `json:"prompt"`
	Params   json.RawMessage `json:"params"`
	MayAllow bool            `json:"mayAllow"`
}

type asking struct {
	id      int
	said    runReply
	params  []param
	press   map[string]any
	done    func(json.RawMessage, error)
	ready   bool
	sending bool
	settled bool
	err     string
}

type param struct{ name, value string }

// runAsks is the confirm line of one page, one ask at a time.
type runAsks struct {
	o     *openSpace
	now   *asking
	count int
}

func (r *runAsks) run(job string, given map[string]any, done func(json.RawMessage, error)) {
	if r.now != nil {
		done(declined, nil)
		return
	}
	app := r.o.m.app
	press := map[string]any{"space": r.o.space, "job": job, "params": given}
	kit.Go(app, callTimeout, "space.run", press, func(raw json.RawMessage, err error) {
		var said runReply
		switch {
		case err != nil:
			done(nil, err)
		case json.Unmarshal(raw, &said) != nil || said.State != "confirm":
			done(raw, nil)
		case r.now != nil || r.o.closed:
			done(declined, nil)
		default:
			r.ask(press, said, done)
		}
	})
}

func (r *runAsks) ask(press map[string]any, said runReply, done func(json.RawMessage, error)) {
	r.count++
	a := &asking{id: r.count, said: said, params: orderedParams(said.Params), press: press, done: done}
	r.now = a
	time.AfterFunc(strayClick, func() {
		r.o.m.app.Post(func() {
			a.ready = true
			r.o.bump()
		})
	})
	r.o.bump()
}

func orderedParams(raw json.RawMessage) []param {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var out []param
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return nil
	}
	for dec.More() {
		key, err := dec.Token()
		if err != nil {
			break
		}
		var v any
		if dec.Decode(&v) != nil {
			break
		}
		out = append(out, param{name: fmt.Sprint(key), value: fmt.Sprint(v)})
	}
	return out
}

func (r *runAsks) settle(a *asking) {
	a.settled = true
	if r.now == a {
		r.now = nil
		r.o.bump()
	}
}

func (r *runAsks) cancel() {
	if a := r.now; a != nil {
		r.settle(a)
		a.done(declined, nil)
	}
}

func (r *runAsks) confirm(a *asking, always bool) {
	if a.settled || a.sending || !a.ready {
		return
	}
	a.sending, a.err = true, ""
	r.o.bump()
	app := r.o.m.app
	send := func() {
		if a.settled {
			return
		}
		args := map[string]any{"confirmed": true}
		for k, v := range a.press {
			args[k] = v
		}
		r.settle(a)
		kit.Go(app, callTimeout, "space.run", args, a.done)
	}
	if !always {
		send()
		return
	}
	allow := map[string]any{"space": a.press["space"], "job": a.press["job"], "allowed": true}
	kit.Go(app, callTimeout, "space.allow", allow, func(_ json.RawMessage, err error) {
		if err != nil {
			a.sending, a.err = false, kit.ErrorText(err)
			r.o.bump()
			return
		}
		send()
	})
}

func inTheOpen(text string) string {
	var out strings.Builder
	for _, c := range text {
		if unicode.Is(unicode.Cf, c) {
			fmt.Fprintf(&out, `\u{%x}`, c)
		} else {
			out.WriteRune(c)
		}
	}
	return out.String()
}

func runLine(o *openSpace, a *asking) {
	app := o.m.app
	sz := kit.Type(app)
	muted := s.TextColor(func() s.Color { return app.Palette.Get().Muted })
	ink := s.TextColor(func() s.Color { return app.Palette.Get().Ink })
	held := func() bool { o.rev.Get(); return !a.ready || a.sending }
	ui.Column().Style(s.Width(s.Fill), s.Padding(8, 12), s.Gap(8), s.NoShrink(true), arrive()).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.Wrap(true)).Children(func() {
			ui.Text(func() string { return fill(tr("spaces.runAsk"), "job", a.said.Job.Label) }).
				Style(s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true), ink)
			kit.Button(app, kit.ButtonProps{Key: "space-run-cancel", Height: 26, Label: func() string { return tr("spaces.cancel") }, OnClick: o.asks.cancel, Disabled: func() bool { o.rev.Get(); return a.sending }})
			kit.Button(app, kit.ButtonProps{Key: "space-run-confirm", Height: 26, Label: func() string { return tr("spaces.run") }, OnClick: func() { o.asks.confirm(a, false) }, Tone: kit.Primary, Disabled: held})
		})
		ui.ScrollView().Style(
			s.Width(s.Fill), s.MaxHeight(160), s.Radius(8), s.Padding(8, 12),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
		).Children(func() {
			for _, p := range a.params {
				decl := a.said.Job.Params[p.name]
				label, value := p.name, p.value
				if decl.Label != "" {
					label = decl.Label
				}
				if title, ok := o.live.sessionTitle(value); ok && decl.Type == "session" {
					value = title
				}
				ui.Text(label+": "+inTheOpen(value)).Selectable().
					Style(s.Font(theme.MonoFont), s.FontSize(sz.Meta), s.Wrap(true), ink)
			}
			ui.Text(inTheOpen(a.said.Prompt)).Selectable().
				Style(s.Font(theme.MonoFont), s.FontSize(sz.Meta), s.Wrap(true), muted)
		})
		ui.Text(func() string { return tr("spaces.runWhy") }).Style(s.FontSize(sz.Meta), s.Wrap(true), muted)
		if a.said.MayAllow {
			ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Center), s.Wrap(true)).Children(func() {
				kit.Button(app, kit.ButtonProps{Key: "space-run-always", Height: 26, Label: func() string { return tr("spaces.runAlways") }, OnClick: func() { o.asks.confirm(a, true) }, Disabled: held})
				ui.Text(func() string { return tr("spaces.runAlwaysMeans") }).
					Style(s.FontSize(sz.Meta), s.Grow(1), s.Basis(240), s.Wrap(true), muted)
			})
		}
		ui.Show(func() bool { o.rev.Get(); return a.err != "" }, func() {
			ui.Text(func() string { o.rev.Get(); return a.err }).
				Style(s.FontSize(sz.Meta), s.Wrap(true), s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
		})
	})
}
