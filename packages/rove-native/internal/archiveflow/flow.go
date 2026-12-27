// Package archiveflow is the one way to archive sessions: it checks what
// archiving would stop or destroy, asks when that matters, and offers Undo.
package archiveflow

import (
	"log"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type options struct{ force, promote bool }

// step runs off the UI thread and returns what to do back on it.
type step func() (func(), error)

type spec struct {
	title, body, confirm, second string
	danger                       bool
	run, runSecond               step
	busy                         func(secondary bool) spec
}

type model struct {
	app     *state.App
	ctx     *ui.Context
	open    *ui.Signal[bool]
	sending *ui.Signal[bool]
	spec    *ui.Signal[*spec]
	errText *ui.Signal[string]
	gen     int
	loading bool
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*model{}
)

func modelFor(app *state.App) *model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	if m := models[app]; m != nil {
		return m
	}
	m := &model{
		app: app, open: ui.NewSignal(false), sending: ui.NewSignal(false),
		spec: ui.NewSignal[*spec](nil), errText: ui.NewSignal(""),
	}
	models[app] = m
	return m
}

// Dialogs mounts the confirmation; the shell calls it once.
func Dialogs(app *state.App) {
	m := modelFor(app)
	m.ctx = ui.Current()
	current := func() spec {
		if s := m.spec.Get(); s != nil {
			return *s
		}
		return spec{}
	}
	kit.Confirm(app, kit.ConfirmProps{
		Key: "archive", Open: m.open,
		Title:       func() string { return current().title },
		Body:        func() string { return current().body },
		Action:      func() string { return current().confirm },
		DangerNow:   func() bool { return current().danger },
		Secondary:   func() string { return current().second },
		OnSecondary: func() { m.press(true) },
		OnConfirm:   func() { m.press(false) },
		Busy:        m.sending.Get,
		Error:       m.errText.Get,
	})
}

func (m *model) show(s spec) {
	m.gen++
	m.spec.Set(&s)
	m.errText.Set("")
	m.sending.Set(false)
	m.open.Set(true)
}

func (m *model) press(secondary bool) {
	s := m.spec.Peek()
	if s == nil || m.sending.Peek() {
		return
	}
	run := s.run
	if secondary {
		run = s.runSecond
	}
	gen := m.gen
	m.sending.Set(true)
	m.errText.Set("")
	go func() {
		done, err := run()
		m.app.Post(func() {
			shown := gen == m.gen && m.open.Peek()
			if shown {
				m.sending.Set(false)
			}
			switch {
			case err == nil:
				if shown {
					m.open.Set(false)
				}
				done()
			case !shown:
				m.failed(err)
			case s.busy != nil && kit.ErrorCode(err) == "TASK_BUSY":
				m.show(s.busy(secondary))
			default:
				m.errText.Set(kit.ErrorText(err))
			}
		})
	}()
}

func (m *model) failed(err error) {
	msg := kit.ErrorText(err)
	if !kit.Uncertain(err) && kit.ErrorCode(err) != "MACHINE_NO_ANSWER" {
		msg = fill("archive.failed", "error", msg)
	}
	kit.Toast(m.ctx, "error", msg)
}

// Request archives the sessions, asking first when rove-web would. done, if
// any, runs on the UI thread once something has been sent and answered. UI thread.
func Request(app *state.App, ids []string, done func()) {
	m := modelFor(app)
	if len(ids) == 0 || m.loading {
		return
	}
	m.loading = true
	payload := app.Payload.Peek()
	snap := snapshot{
		rows:  slices.Clone(payload.Tasks),
		tabs:  app.Tabs.Peek(),
		gates: slices.Clone(payload.Gates),
	}
	if done == nil {
		done = func() {}
	}
	go func() {
		var reply struct {
			Machines []machine `json:"machines"`
		}
		err := kit.Call(app, 15*time.Second, "machines.list", map[string]any{}, &reply)
		for _, row := range reply.Machines {
			if row.Sandbox {
				snap.boxes = append(snap.boxes, row)
			}
		}
		var next func()
		switch {
		case err != nil:
			next = func() { m.failed(err) }
		case len(ids) == 1:
			next = m.single(snap, ids[0], done)
		default:
			next = m.many(snap, ids, done)
		}
		app.Post(func() {
			m.loading = false
			next()
		})
	}()
}

func (m *model) preflight(snap snapshot, ids map[string]bool) []check {
	want := make([]string, 0, len(ids))
	for _, t := range snap.rows {
		if ids[t.ID] {
			want = append(want, t.ID)
		}
	}
	var reply struct {
		Tasks []check `json:"tasks"`
	}
	if err := kit.Call(m.app, 15*time.Second, "task.archivePreflight", map[string]any{"taskIds": want}, &reply); err != nil {
		log.Printf("[rove-native] task.archivePreflight: %v", err)
		reply.Tasks = nil
	}
	read := map[string]bool{}
	for _, c := range reply.Tasks {
		read[c.TaskID] = true
	}
	for _, t := range within(snap.rows, ids) {
		if !read[t.ID] && snap.live(t) {
			reply.Tasks = append(reply.Tasks, check{TaskID: t.ID, Live: 1, Blocked: "unknown"})
		}
	}
	return reply.Tasks
}

func title(snap snapshot, id string) string {
	for _, t := range snap.rows {
		if t.ID == id {
			return t.Name()
		}
	}
	return id
}

// single returns the UI-thread action for one session.
func (m *model) single(snap snapshot, id string, done func()) func() {
	name := title(snap, id)
	run := func(o options) step { return m.archiveOne(id, name, o, done) }
	busy := func(promote bool) spec {
		return spec{
			title: i18n.Peek("archive.busyTitle"), body: fill("archive.busyBody", "title", name),
			confirm: i18n.Peek("archive.busyConfirm"), danger: true,
			run: run(options{force: true, promote: promote}),
		}
	}
	ask := func(s spec) func() { return func() { m.show(s) } }
	askBusy := func(notes []string) spec {
		s := busy(false)
		s.body = strings.Join(append([]string{s.body}, notes...), "\n\n")
		return s
	}
	attempt := func() {
		m.loading = true
		go func() {
			ok, err := run(options{})()
			m.app.Post(func() {
				m.loading = false
				switch {
				case err == nil:
					ok()
				case kit.ErrorCode(err) == "TASK_BUSY":
					m.show(askBusy(nil))
				default:
					m.failed(err)
				}
			})
		}()
	}
	for _, box := range snap.boxes {
		if box.SandboxOwner == id {
			return ask(spec{
				title:   fill("archive.sandboxTitle", "title", name),
				body:    fill("archive.sandboxBody", "machine", box.Alias),
				confirm: i18n.Peek("archive.sandboxConfirm"), danger: true,
				run:  run(options{}),
				busy: func(bool) spec { return busy(false) },
			})
		}
	}
	reach := subtree(snap.rows, id)
	going := within(snap.rows, reach)
	var checked []check
	if slices.ContainsFunc(going, snap.live) {
		checked = m.preflight(snap, reach)
	}
	notes := stopNotes(going, checked)
	children := 0
	var own []state.Task
	for _, t := range snap.rows {
		child := t.ParentTaskID == id
		if child && t.Connector != "bot-chat" {
			children++
		}
		if t.ID == id || child && t.Connector == "bot-chat" {
			own = append(own, t)
		}
	}
	if children == 0 {
		var row check
		for _, c := range checked {
			if c.TaskID == id {
				row = c
			}
		}
		unknown := row.Blocked == "unknown"
		if row.Blocked != "" && !unknown {
			return ask(askBusy(append([]string{name + " · " + why(row.Blocked)}, notes...)))
		}
		if !row.Lost && !unknown {
			return attempt
		}
		head := name
		if unknown {
			head += " · " + why("unknown")
		}
		return ask(spec{
			title: i18n.Peek("archive.askOne"), body: strings.Join(append([]string{head}, notes...), "\n\n"),
			confirm: i18n.Peek("archive.confirm"), danger: true,
			run:  run(options{}),
			busy: func(bool) spec { return busy(false) },
		})
	}
	all := fill("archive.all", "count", strconv.Itoa(len(going)))
	var still []string
	for _, c := range checked {
		for _, t := range going {
			if c.Blocked != "" && t.ID == c.TaskID {
				still = append(still, t.Name()+" · "+why(c.Blocked))
			}
		}
	}
	body := append([]string{i18n.Peek("archive.childrenBody")}, stopNotes(own, checked)...)
	if len(notes) > 0 {
		body = append(body, all+"\n"+strings.Join(notes, "\n"))
	}
	if len(still) > 0 {
		body = append(body, i18n.Peek("archive.stillBusy")+"\n"+list(still))
	}
	return ask(spec{
		title: fill("archive.childrenTitle", "title", name, "count", strconv.Itoa(children)),
		body:  strings.Join(body, "\n\n"), confirm: i18n.Peek("archive.childrenPromote"), second: all,
		run:       run(options{promote: true}),
		runSecond: run(options{}),
		busy:      func(secondary bool) spec { return busy(!secondary) },
	})
}

func (m *model) many(snap snapshot, ids []string, done func()) func() {
	picked, reach := map[string]bool{}, map[string]bool{}
	for _, id := range ids {
		picked[id] = true
		for below := range subtree(snap.rows, id) {
			reach[below] = true
		}
	}
	checked := m.preflight(snap, reach)
	p := snap.plan(picked, checked)
	var skipped, chosen, along []string
	for _, t := range snap.rows {
		if picked[t.ID] && p.blocked[t.ID] != "" {
			skipped = append(skipped, t.Name()+" · "+p.blocked[t.ID])
		}
	}
	var left []string
	if len(skipped) > 0 {
		left = []string{i18n.Peek("archive.skipped") + "\n" + list(skipped)}
	}
	if len(p.roots) == 0 {
		msg := strings.Join(append([]string{i18n.Peek("archive.nothing")}, left...), "\n")
		return func() { kit.Toast(m.ctx, "error", msg) }
	}
	for _, t := range p.going {
		if picked[t.ID] {
			chosen = append(chosen, t.Name())
		} else {
			along = append(along, t.Name())
		}
	}
	body := []string{list(chosen)}
	if len(along) > 0 {
		body = append(body, i18n.Peek("archive.along")+"\n"+list(along))
	}
	body = append(append(body, stopNotes(p.going, checked)...), left...)
	heading := i18n.Peek("archive.askOne")
	if len(p.going) != 1 {
		heading = fill("archive.ask", "count", strconv.Itoa(len(p.going)))
	}
	lost := slices.ContainsFunc(checked, func(c check) bool {
		return c.Lost && slices.ContainsFunc(p.going, func(t state.Task) bool { return t.ID == c.TaskID })
	})
	s := spec{
		title: heading, body: strings.Join(body, "\n\n"),
		confirm: i18n.Peek("archive.confirm"), danger: lost,
		run: m.archiveMany(p, done),
	}
	return func() { m.show(s) }
}
