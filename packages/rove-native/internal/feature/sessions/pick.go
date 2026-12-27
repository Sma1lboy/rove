package sessions

import (
	"crypto/rand"
	"errors"
	"fmt"
	"rove-native/internal/archiveflow"
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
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
		if err := kit.Call(app, 20*time.Second, "task.group", send, nil); err != nil {
			failed = append(failed, kit.ErrorText(err))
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
	item("archiveMany").OnClick(func() { archiveflow.OpenMany(r.app, taskIDs(tasks), func() { r.picked.Clear() }) })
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
		case !force && kit.ErrorCode(err) == "DIRTY_WORKTREE":
			refused = append(refused, t)
		default:
			failed = append(failed, t.Name()+": "+kit.ErrorText(err))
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

// pickBar floats over the foot of the list while sessions are picked.
func (r *rail) pickBar() {
	app := r.app
	ui.Show(func() bool { return len(r.pickedTasks()) > 0 }, func() {
		hovered := ui.NewSignal(false)
		text := func() string {
			all := app.Payload.Get().Tasks
			reach := map[string]bool{}
			for _, t := range r.pickedTasks() {
				for _, c := range archiveflow.Reach(all, t.ID) {
					reach[c.ID] = true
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
			).OnHover(hovered.Set).OnClick(func() { archiveflow.OpenMany(r.app, taskIDs(r.pickedTasks()), func() { r.picked.Clear() }) }).
				Key("sessions-pick-archive").Role(ui.RoleButton).Label(text).Children(func() {
				icons.Icon("archive").Style(s.Width(14), s.Height(14), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
				ui.Text(text).Style(s.FontSize(kit.Type(app).Meta()), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			})
		})
	}, func() {})
}

func taskIDs(tasks []state.Task) []string {
	ids := make([]string, len(tasks))
	for i, t := range tasks {
		ids[i] = t.ID
	}
	return ids
}
