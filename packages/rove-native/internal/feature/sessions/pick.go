package sessions

import (
	"crypto/rand"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func (r *rail) pickable(it Item) bool {
	if it.Kind != KindTask {
		return false
	}
	task, ok := findTask(r.app, it.ID)
	return ok && task.Connector != "bot"
}

// pickClick handles a press on a row; true means it changed the pick and must not open the session.
func (r *rail) pickClick(it Item, mods ui.Modifiers) bool {
	cursor := r.cursor.Peek()
	if cursor == "" {
		cursor = "t:" + r.app.Selected.Peek()
	}
	r.keyed.Set(false)
	r.cursor.Set(it.Key)
	if !r.pickable(it) {
		r.picked.Clear()
		r.anchor = ""
		return false
	}
	var ids []string
	for _, stop := range r.stops() {
		if r.pickable(stop) {
			ids = append(ids, stop.ID)
		}
	}
	cursorID := strings.TrimPrefix(cursor, "t:")
	switch {
	case mods&ui.Shift != 0:
		if r.anchor == "" && slices.Contains(ids, cursorID) {
			r.anchor = cursorID
		}
		from, to := slices.Index(ids, r.anchor), slices.Index(ids, it.ID)
		if from < 0 {
			from = to
		}
		if to >= 0 {
			r.picked.Replace(ids[min(from, to) : max(from, to)+1]...)
		}
	case mods&(ui.Super|ui.Ctrl) != 0:
		if r.picked.PeekLen() == 0 && slices.Contains(ids, cursorID) {
			r.picked.Add(cursorID)
		}
		r.picked.Toggle(it.ID)
		r.anchor = it.ID
	default:
		r.picked.Clear()
		r.anchor = it.ID
		return false
	}
	return true
}

// pickedTasks is the picked sessions still on screen, in row order.
func (r *rail) pickedTasks() (out []state.Task) {
	if r.picked.Len() == 0 {
		return nil
	}
	for _, it := range r.items() {
		if it.Kind == KindTask && r.picked.Has(it.ID) {
			if task, ok := findTask(r.app, it.ID); ok {
				out = append(out, task)
			}
		}
	}
	return out
}

func newGroupID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func groupEach(app *state.App, tasks []state.Task, args map[string]any) error {
	var failed []string
	for _, t := range tasks {
		send := map[string]any{"taskId": t.ID}
		for k, v := range args {
			send[k] = v
		}
		if err := call(app, 20*time.Second, "task.group", send, nil); err != nil {
			failed = append(failed, errorText(err))
		}
	}
	if len(failed) > 0 {
		return errors.New(strings.Join(failed, "\n"))
	}
	return nil
}

func (r *rail) pickMenu(m *ui.Menu, tasks []state.Task) {
	app := r.app
	count := strconv.Itoa(len(tasks))
	item := func(key string) *ui.MenuItem { return m.Item(fill("sessions."+key, "count", count)) }
	local := !slices.ContainsFunc(tasks, func(t state.Task) bool {
		return t.Machine != nil || t.ParentTaskID != "" || t.Repo != tasks[0].Repo
	})
	if local {
		item("groupMany").OnClick(func() {
			id := newGroupID()
			askText(app, textReq{
				title: i18n.Peek("sessions.groupName"), submit: i18n.Peek("sessions.groupSubmit"), required: true,
				run: func(title string) error {
					if err := groupEach(app, tasks, map[string]any{"groupId": id, "title": title}); err != nil {
						return err
					}
					app.Post(func() { r.picked.Clear() })
					return nil
				},
			})
		})
	}
	var grouped []state.Task
	for _, t := range tasks {
		if t.GroupTitle != "" {
			grouped = append(grouped, t)
		}
	}
	if len(grouped) > 0 {
		item("ungroup").OnClick(func() {
			r.picked.Clear()
			background(app, func() error { return groupEach(app, grouped, nil) })
		})
	}
	m.Separator()
	item("archiveMany").OnClick(func() { archiveMany(r.app, tasks, func() { r.picked.Clear() }) })
	item("removeMany").Danger().OnClick(func() {
		ask(app, confirmReq{
			title: fill("sessions.removeManyTitle", "count", count), body: i18n.Peek("sessions.removeManyBody"),
			ok: i18n.Peek("sessions.deleteConfirm"), danger: true,
			run: func(bool) error {
				app.Post(func() { r.picked.Clear() })
				go removeMany(app, tasks, false)
				return nil
			},
		})
	})
}

// removeMany deletes one at a time; a dirty worktree is refused and asked about once, for all of them.
func removeMany(app *state.App, tasks []state.Task, force bool) {
	var refused []state.Task
	var failed []string
	done := 0
	for _, t := range tasks {
		err := runDelete(app, t, force, false)
		switch {
		case err == nil:
			done++
		case !force && errorCode(err) == "DIRTY_WORKTREE":
			refused = append(refused, t)
		default:
			failed = append(failed, t.Name()+": "+errorText(err))
		}
	}
	app.Post(func() {
		if done > 0 {
			toast(app, "", fill("sessions.removedMany", "count", strconv.Itoa(done)))
		}
		if len(failed) > 0 {
			toast(app, "error", strings.Join(failed, "\n"))
		}
		if len(refused) == 0 {
			return
		}
		names := make([]string, len(refused))
		for i, t := range refused {
			names[i] = t.Name()
		}
		ask(app, confirmReq{
			title: i18n.Peek("sessions.removeManyDirtyTitle"),
			body:  i18n.Peek("sessions.removeManyDirtyBody") + "\n\n" + strings.Join(names, "\n"),
			ok:    i18n.Peek("sessions.forceDeleteConfirm"), danger: true,
			run: func(bool) error {
				go removeMany(app, refused, true)
				return nil
			},
		})
	})
}

type archivePlan struct {
	roots, going []state.Task
	chosen       []string
	skipped      []string
}

// planArchive is rove-web's archivePlan: busy and unavailable sessions, and their ancestors, stay.
func planArchive(payload state.Payload, owners map[string]bool, picked map[string]bool, checked map[string]preflightRow) (p archivePlan) {
	tasks := payload.Tasks
	byID := map[string]state.Task{}
	asked := map[string]bool{}
	for _, g := range payload.Gates {
		if g.Status == "open" {
			asked[g.TaskID] = true
		}
	}
	blocked := map[string]string{}
	for _, t := range tasks {
		byID[t.ID] = t
		busy := checked[t.ID].Blocked
		if busy == "" {
			kind := ""
			if t.RowStatus != nil {
				kind = t.RowStatus.Kind
			}
			activity := ""
			if t.Activity != nil {
				activity = t.Activity.State
			}
			switch {
			case activity == "permission_needed" || kind == "needs-input" || asked[t.ID]:
				busy = "waiting"
			case activity == "running" || kind == "running" || kind == "busy":
				busy = "working"
			}
		}
		switch {
		case t.Deleting || t.Connector == "bot" || t.Connector == "bot-chat" || t.Routine || (t.Machine != nil && t.Machine.Stale) || owners[t.ID]:
			blocked[t.ID] = i18n.Peek("sessions.archiveSkip")
		case busy != "":
			blocked[t.ID] = blockedText(busy)
		}
	}
	own := make(map[string]string, len(blocked))
	for id, why := range blocked {
		own[id] = why
	}
	for _, t := range tasks {
		why, ok := own[t.ID]
		if !ok {
			continue
		}
		seen := map[string]bool{t.ID: true}
		for up := t.ParentTaskID; up != "" && blocked[up] == "" && !seen[up]; up = byID[up].ParentTaskID {
			seen[up] = true
			blocked[up] = fill("sessions.archiveChildBusy", "child", t.Name(), "why", why)
		}
	}
	under := map[string]bool{}
	var chosen []state.Task
	for _, t := range tasks {
		switch {
		case !picked[t.ID]:
		case blocked[t.ID] != "":
			p.skipped = append(p.skipped, t.Name()+" · "+blocked[t.ID])
		default:
			chosen = append(chosen, t)
			p.chosen = append(p.chosen, t.ID)
			for id := range subtreeOf(tasks, t.ID) {
				if id != t.ID {
					under[id] = true
				}
			}
		}
	}
	root := map[string]bool{}
	for _, t := range chosen {
		if !under[t.ID] {
			p.roots, root[t.ID] = append(p.roots, t), true
		}
	}
	for _, t := range tasks {
		if under[t.ID] || root[t.ID] {
			p.going = append(p.going, t)
		}
	}
	return p
}

// archiveMany asks before anything is written; done runs once the person has confirmed.
func archiveMany(app *state.App, tasks []state.Task, done func()) {
	if len(tasks) == 1 {
		Archive(app, tasks[0].ID)
		return
	}
	payload := app.Payload.Peek()
	picked := map[string]bool{}
	reach := map[string]bool{}
	for _, t := range tasks {
		picked[t.ID] = true
		for id := range subtreeOf(payload.Tasks, t.ID) {
			reach[id] = true
		}
	}
	ids := make([]string, 0, len(reach))
	for id := range reach {
		ids = append(ids, id)
	}
	go func() {
		owners := map[string]bool{}
		for _, box := range sandboxes(app) {
			owners[box.SandboxOwner] = true
		}
		checked := preflight(app, ids)
		app.Post(func() { confirmArchive(app, planArchive(app.Payload.Peek(), owners, picked, checked), checked, done) })
	}()
}

func confirmArchive(app *state.App, p archivePlan, checked map[string]preflightRow, done func()) {
	var skipped string
	if len(p.skipped) > 0 {
		skipped = i18n.Peek("sessions.archiveSkipped") + "\n" + named(p.skipped)
	}
	if len(p.roots) == 0 {
		toast(app, "error", strings.TrimSpace(i18n.Peek("sessions.archiveNothing")+"\n"+skipped))
		return
	}
	var picked, along []string
	lost := false
	for _, t := range p.going {
		if slices.Contains(p.chosen, t.ID) {
			picked = append(picked, t.Name())
		} else {
			along = append(along, t.Name())
		}
		lost = lost || checked[t.ID].Lost
	}
	body := []string{named(picked)}
	if len(along) > 0 {
		body = append(body, i18n.Peek("sessions.archiveAlong")+"\n"+named(along))
	}
	body = append(body, stopNotes(p.going, checked)...)
	if skipped != "" {
		body = append(body, skipped)
	}
	title := i18n.Peek("sessions.archiveAskOne")
	if len(p.going) > 1 {
		title = fill("sessions.archiveAsk", "count", strconv.Itoa(len(p.going)))
	}
	ask(app, confirmReq{
		title: title, body: strings.Join(body, "\n\n"), ok: i18n.Peek("sessions.menuArchive"), danger: lost,
		run: func(bool) error {
			go archiveEach(app, p.roots)
			app.Post(done)
			return nil
		},
	})
}

// archiveEach archives the roots, six at a time, and offers one Undo for what changed. It never retries.
func archiveEach(app *state.App, roots []state.Task) {
	var (
		mu      sync.Mutex
		wg      sync.WaitGroup
		replies = map[string]archiveReply{}
		changed int
		failed  []string
	)
	slots := make(chan struct{}, 6)
	for _, t := range roots {
		wg.Add(1)
		slots <- struct{}{}
		go func() {
			defer func() { <-slots; wg.Done() }()
			var reply archiveReply
			err := call(app, 30*time.Second, "task.archive", map[string]any{"taskId": t.ID, "archived": true}, &reply)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				failed = append(failed, t.Name()+": "+errorText(err))
				return
			}
			replies[t.ID] = reply
			changed += max(len(reply.Changed), 1)
		}()
	}
	wg.Wait()
	app.Post(func() {
		if len(failed) > 0 {
			toast(app, "error", strings.Join(failed, "\n"))
		}
		app.RefreshTasks()
		if changed == 0 {
			return
		}
		text := i18n.Peek("sessions.archivedOne")
		if changed > 1 {
			text = fill("sessions.archivedMany", "count", strconv.Itoa(changed))
		}
		toastWith(app, ui.Toast{
			ID: "sessions-archived-many", Title: text, Action: i18n.Peek("sessions.undo"), Timeout: 8 * time.Second,
			OnAction: func() {
				for id, reply := range replies {
					undoArchive(app, id, archiveReply{Changed: reply.Changed})
				}
			},
		})
	})
}

// pickBar floats over the foot of the list while sessions are picked.
func (r *rail) pickBar() {
	app := r.app
	ui.Show(func() bool { return len(r.pickedTasks()) > 0 }, func() {
		hovered := ui.NewSignal(false)
		text := func() string {
			all := app.Payload.Get().Tasks
			reach := map[string]bool{}
			for _, t := range r.pickedTasks() {
				for id := range subtreeOf(all, t.ID) {
					reach[id] = true
				}
			}
			if len(reach) == 1 {
				return i18n.T("sessions.archiveOne")
			}
			return strings.ReplaceAll(i18n.T("sessions.archiveMany"), "{count}", strconv.Itoa(len(reach)))
		}
		ui.Box().Style(
			s.Position(s.Absolute), s.Left(6), s.Right(6), s.Bottom(8), s.Padding(4), s.Radius(8),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Background(func() s.Color { return app.Palette.Get().Menu }),
		).Children(func() {
			ui.Row().Style(
				s.Width(s.Fill), s.Height(28), s.Padding(0, 8), s.Gap(8), s.Align(s.Center), s.Radius(6),
				s.Cursor(s.CursorPointer), s.Background(hoverFill(app, hovered)),
			).OnHover(hovered.Set).OnClick(func() { archiveMany(r.app, r.pickedTasks(), func() { r.picked.Clear() }) }).
				Key("sessions-pick-archive").Role(ui.RoleButton).Label(text).Children(func() {
				icons.Icon("archive").Style(s.Width(14), s.Height(14), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				ui.Text(text).Style(s.FontSize(sessionType(app).Meta()), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
		})
	}, func() {})
}
