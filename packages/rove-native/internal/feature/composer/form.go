package composer

import (
	"context"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// The exports below lend the composer's attachments and engine menu to a prompt
// written somewhere else. The handle says which session and draft files land in.

func FilesView(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	filesView(app, sc, h, func() []pendingAttachment { return sc.pendingOf(sessionKey(h.TaskID(), h.TabID())) })
}

func AttachButton(app *state.App, h feature.ComposerHandle) { attachButtonView(app, stateOf(app), h) }

func DropFiles(app *state.App, h feature.ComposerHandle, paths []string) {
	stateOf(app).attachPaths(h, paths)
}

// PasteFiles attaches what is on the clipboard and reports whether it took it.
func PasteFiles(app *state.App, h feature.ComposerHandle) bool {
	sc := stateOf(app)
	png, files := sc.clip()
	switch {
	case len(files) > 0:
		sc.attachPaths(h, files)
	case len(png) > 0:
		sc.attachImage(h, "pasted-image.png", png)
	default:
		return false
	}
	return true
}

// PendingFiles counts the uploads that have not finished, failed ones included.
func PendingFiles(app *state.App, h feature.ComposerHandle) int {
	return len(stateOf(app).pendingOf(sessionKey(h.TaskID(), h.TabID())))
}

// WhenUploaded calls done once nothing is uploading for the handle: true with
// every file attached, false when one of them cannot be. UI thread.
func WhenUploaded(app *state.App, h feature.ComposerHandle, done func(ok bool)) {
	sc := stateOf(app)
	session := sessionKey(h.TaskID(), h.TabID())
	pending := sc.pendingOf(session)
	switch {
	case slices.ContainsFunc(pending, func(p pendingAttachment) bool { return p.Failed != "" }):
		done(false)
	case len(pending) == 0:
		done(true)
	default:
		sc.waiting[session] = done
	}
}

func (sc *composerState) settleWaiting(session string, ok bool) {
	done := sc.waiting[session]
	if done == nil || ok && len(sc.pending[session]) > 0 {
		return
	}
	delete(sc.waiting, session)
	done(ok)
}

func DropPending(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	delete(sc.waiting, sessionKey(h.TaskID(), h.TabID()))
	for _, p := range sc.pendingOf(sessionKey(h.TaskID(), h.TabID())) {
		if u := sc.uploads[p.Key]; u != nil {
			sc.dropUpload(u)
		}
	}
}

type formPicker struct {
	app *state.App
	rev *ui.Signal[int]

	engines   []engineInfo
	preferred string
	problem   string
	want      feature.EngineSet
	avoid     string
	machine   string
	there     map[string]bool
	picked    string
	sets      map[string]feature.EngineSet
	saved     func(engine string) feature.EngineSet
	keep      func(feature.EngineSet)
	seq       int

	chip   ui.Element
	open   *ui.Signal[bool]
	choice *ui.Signal[engineChoiceState]
	search *ui.Signal[string]
	cursor *ui.Signal[int]
}

// NewPicker is one form's engine menu; it holds that form's pick.
func NewPicker(app *state.App, saved func(string) feature.EngineSet, keep func(feature.EngineSet)) feature.EnginePicker {
	p := &formPicker{
		app: app, rev: ui.NewSignal(0), saved: saved, keep: keep,
		open: ui.NewSignal(false), choice: ui.NewSignal(engineChoiceState{}),
		search: ui.NewSignal(""), cursor: ui.NewSignal(0),
	}
	return p
}

func (p *formPicker) bump() { p.rev.Set(p.rev.Peek() + 1) }

func (p *formPicker) Reset(want feature.EngineSet, avoid, machine string) {
	p.want, p.avoid, p.machine = want, avoid, machine
	p.picked, p.sets, p.there, p.problem = "", map[string]feature.EngineSet{}, nil, ""
	p.open.Set(false)
	p.bump()
	p.fetch()
}

func (p *formPicker) Refresh() { p.fetch() }

func (p *formPicker) Avoid(protocol string) {
	p.avoid = protocol
	p.bump()
}

func (p *formPicker) fetch() {
	p.seq++
	seq, machine := p.seq, p.machine
	if p.sets == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Engines   []engineInfo `json:"engines"`
			Preferred string       `json:"preferred"`
		}
		err := p.app.Client.Request(ctx, "engines.list", nil, &reply)
		var remote struct {
			Engines []engineInfo `json:"engines"`
		}
		if err == nil && machine != "" {
			// A machine that cannot be asked keeps the local list.
			_ = p.app.Client.Request(ctx, "machines.engines", map[string]any{"machine": machine}, &remote)
		}
		p.app.Post(func() {
			if seq != p.seq {
				return
			}
			if err != nil {
				p.problem = kit.ErrorText(err)
				p.bump()
				return
			}
			p.problem, p.preferred, p.engines, p.there = "", reply.Preferred, reply.Engines, nil
			if len(remote.Engines) > 0 {
				p.there = map[string]bool{}
				for _, e := range remote.Engines {
					p.there[e.ID] = e.Installed == nil || *e.Installed
					if p.find(e.ID) == nil {
						p.engines = append(p.engines, e)
					}
				}
			}
			for i := range p.engines {
				icon := icons.ParseEngineIcon(p.engines[i].Icon)
				p.engines[i].icon = engineIcon{svg: icon.SVG, img: icon.Img}
			}
			p.bump()
		})
	}()
}

func (p *formPicker) find(id string) *engineInfo {
	for i := range p.engines {
		if p.engines[i].ID == id {
			return &p.engines[i]
		}
	}
	return nil
}

func signedOut(e engineInfo) bool { return e.Ready != nil && !*e.Ready }

func (p *formPicker) offered() []engineInfo {
	return slices.DeleteFunc(slices.Clone(p.engines), func(e engineInfo) bool {
		return e.Enabled != nil && !*e.Enabled || p.there == nil && e.Installed != nil && !*e.Installed
	})
}

func (p *formPicker) usable(id string) bool { return p.there == nil || p.there[id] }

func (p *formPicker) engineID() string {
	p.rev.Get()
	pool := slices.DeleteFunc(p.offered(), func(e engineInfo) bool { return !p.usable(e.ID) })
	has := func(list []engineInfo, id string) bool {
		return slices.ContainsFunc(list, func(e engineInfo) bool { return e.ID == id })
	}
	if has(pool, p.picked) {
		return p.picked
	}
	if p.avoid != "" {
		pool = slices.DeleteFunc(pool, func(e engineInfo) bool {
			protocol := e.Protocol
			if protocol == "" {
				protocol = e.ID
			}
			return protocol == p.avoid || signedOut(e)
		})
	}
	for _, id := range []string{p.want.Engine, p.preferred} {
		if has(pool, id) {
			return id
		}
	}
	for _, e := range pool {
		if !signedOut(e) {
			return e.ID
		}
	}
	if len(pool) > 0 {
		return pool[0].ID
	}
	return ""
}

func (p *formPicker) setOf(id string) feature.EngineSet {
	want, ok := p.sets[id]
	if !ok {
		if p.want.Engine == id {
			want = p.want
		} else {
			want = p.saved(id)
		}
	}
	out := feature.EngineSet{Engine: id}
	if e := p.find(id); e != nil {
		if e.AcceptsModel == nil || *e.AcceptsModel {
			out.Model = want.Model
		}
		if slices.Contains(e.EffortLevels, want.Effort) {
			out.Effort = want.Effort
		}
	}
	return out
}

func (p *formPicker) Set() feature.EngineSet {
	id := p.engineID()
	if id == "" {
		return feature.EngineSet{}
	}
	return p.setOf(id)
}

func (p *formPicker) Name() string {
	if e := p.find(p.engineID()); e != nil {
		return e.Name
	}
	return ""
}

func (p *formPicker) Ready() bool {
	e := p.find(p.engineID())
	return e != nil && !signedOut(*e)
}

func (p *formPicker) Problem() string {
	p.rev.Get()
	return p.problem
}

func (p *formPicker) Keep() {
	if set := p.Set(); set.Engine != "" {
		p.keep(set)
	}
}

func (p *formPicker) pick(id string) {
	p.picked = id
	p.bump()
}

func (p *formPicker) Cycle() {
	var ids []string
	for _, e := range p.offered() {
		if p.usable(e.ID) && !signedOut(e) {
			ids = append(ids, e.ID)
		}
	}
	if len(ids) == 0 {
		return
	}
	p.pick(ids[(slices.Index(ids, p.engineID())+1)%len(ids)])
}

func (p *formPicker) Open() {
	p.choice.Set(engineChoiceState{})
	p.search.Set("")
	p.cursor.Set(0)
	p.open.Set(true)
}

func (p *formPicker) show(view string) {
	p.choice.Set(engineChoiceState{View: view})
	p.search.Set("")
	p.cursor.Set(0)
}

func (p *formPicker) rows(view string) []pickRow {
	set := p.Set()
	spec := choiceSpec{
		choice: engineChoiceState{View: view, Engine: set.Engine, Model: set.Model, Effort: set.Effort},
		name:   p.Name(), engine: true, search: p.search.Get, show: p.show,
		edit: func(edit func(*engineChoiceState)) {
			c := engineChoiceState{Engine: set.Engine, Model: set.Model, Effort: set.Effort}
			edit(&c)
			p.sets[set.Engine] = feature.EngineSet{Engine: set.Engine, Model: c.Model, Effort: c.Effort}
			p.bump()
		},
	}
	if e := p.find(set.Engine); e != nil {
		spec.models, spec.efforts = e.Models, e.EffortLevels
		spec.model = e.AcceptsModel == nil || *e.AcceptsModel
	}
	if view == "engine" {
		for _, e := range p.offered() {
			id, label := e.ID, e.Name
			switch {
			case !p.usable(id):
				label += " · " + i18n.T("composer.notThere")
			case signedOut(e):
				label += " · " + i18n.T("composer.signIn")
			}
			spec.engines = append(spec.engines, pickRow{Key: "composer-engine-option:" + id, Label: label, Selected: id == set.Engine, Run: func() {
				if p.usable(id) {
					p.pick(id)
					p.show("")
				}
			}})
		}
	}
	return choiceRows(spec)
}

func (p *formPicker) Focus() { p.chip.Focus() }

func (p *formPicker) Chip(disabled func() bool) {
	app := p.app
	sz := kit.Type(app)
	label := func() string {
		set := p.Set()
		if set.Engine == "" {
			return i18n.T("composer.chooseEngine")
		}
		parts := []string{p.Name()}
		if e := p.find(set.Engine); e != nil && set.Model != "" {
			parts = append(parts, formatModelLabel(e.ID, set.Model, e.Models))
		}
		if set.Effort != "" {
			parts = append(parts, set.Effort)
		}
		return strings.Join(parts, " · ")
	}
	btn := ui.Button("").Key("form-engine").
		Label(func() string { return i18n.T("composer.engineTitle") + ": " + label() }).
		Disabled(disabled).
		OnClick(func() {
			if p.open.Peek() {
				p.open.Set(false)
				return
			}
			p.Open()
		})
	btn.Ref(&p.chip)
	btn.OnKey(func(ev ui.KeyEvent) bool {
		if !p.open.Peek() {
			return false
		}
		rows := p.rows(p.choice.Peek().View)
		return listKeys(feature.ComposerKey{Key: ev.Key, Mods: ev.Mods}, p.cursor, len(rows),
			func() { p.open.Set(false) }, func(at int) { rows[at].Run() })
	})
	btn.Style(
		s.Height(32), s.Padding(0, 10), s.Radius(8), s.Gap(6), s.Align(s.Center), s.MaxWidth(320),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(s.Transparent), s.Hover(s.Background(s.Palette.SurfaceHover)), s.Cursor(s.CursorPointer),
	).Children(func() {
		engineChipFace(app, func() sessionModelInfo {
			p.rev.Get()
			if e := p.find(p.engineID()); e != nil {
				return sessionModelInfo{Icon: e.icon}
			}
			return sessionModelInfo{}
		})
		ui.Text(label).Style(
			s.FontSize(sz.Body), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		icons.Icon("chevron-down").Style(
			s.Width(14), s.Height(14), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	ui.PopoverBase(btn, p.open, p.menu, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 6})
}

func (p *formPicker) menu(panel ui.Element) {
	app := p.app
	popoverPanel(app, panel)
	ui.Text(func() string { return i18n.T("composer.engineTitle") }).Style(popoverHeadingStyle(app))
	ui.DynamicOn(func() string { return p.choice.Get().View }, func(view string) {
		if view != "" {
			kit.Link(app, "composer-pick-back", func() string { return i18n.T("composer.back") }, func() { p.show("") }, kit.Ink).KeepFocus()
		}
		if view == "model" {
			ui.TextInput(p.search).Key("composer-model-search").
				Placeholder(func() string { return i18n.T("composer.searchModel") }).
				Style(s.Width(s.Fill), s.Height(30), s.Radius(8)).
				Focus()
		}
	})
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(320)).Children(func() {
		ui.DynamicOn(func() string {
			set := p.Set()
			return p.choice.Get().View + "\x00" + set.Engine + "\x00" + set.Model + "\x00" + set.Effort + "\x00" + p.search.Get()
		}, func(string) {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
				for i, row := range p.rows(p.choice.Peek().View) {
					menuRow(app,
						func() bool { return row.Selected },
						func() bool { return p.cursor.Get() == i },
						row.Label, row.Key, row.Run,
						func() { p.cursor.Set(i) },
					)
				}
			})
		})
	})
}
