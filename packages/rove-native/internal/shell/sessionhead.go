package shell

import (
	"context"
	"fmt"
	"log"
	"math"
	"sort"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	wksp "rove-native/internal/feature/workspace"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type stackData struct {
	path  []state.Task
	level []state.Task
	kids  []state.Task
	base  string
}

func isSHA(text string) bool {
	if len(text) < 7 || len(text) > 40 {
		return false
	}
	for _, r := range text {
		if (r < '0' || r > '9') && (r < 'a' || r > 'f') && (r < 'A' || r > 'F') {
			return false
		}
	}
	return true
}

func stackParent(rows []state.Task, row state.Task) (state.Task, bool) {
	if row.SharesWorkspace != "" || row.BaseRef == "" {
		return state.Task{}, false
	}
	for _, r := range rows {
		if r.ID != row.ID && r.Branch != "" && r.Branch == row.BaseRef {
			return r, true
		}
	}
	if isSHA(row.BaseRef) && row.ParentTaskID != "" {
		for _, r := range rows {
			if r.ID == row.ParentTaskID {
				return r, true
			}
		}
	}
	return state.Task{}, false
}

func stackedOn(rows []state.Task, id string) []state.Task {
	var out []state.Task
	for _, r := range rows {
		if r.Deleting {
			continue
		}
		if parent, ok := stackParent(rows, r); ok && parent.ID == id {
			out = append(out, r)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].CreatedAt < out[j].CreatedAt })
	return out
}

func containsTask(list []state.Task, id string) bool {
	for _, item := range list {
		if item.ID == id {
			return true
		}
	}
	return false
}

func stackOf(rows []state.Task, row state.Task) (stackData, bool) {
	var path []state.Task
	cur, ok := stackParent(rows, row)
	for ok && len(path) < 20 && !containsTask(path, cur.ID) {
		path = append([]state.Task{cur}, path...)
		cur, ok = stackParent(rows, cur)
	}
	kids := stackedOn(rows, row.ID)
	if len(path) == 0 && len(kids) == 0 {
		return stackData{}, false
	}
	var level []state.Task
	if len(path) > 0 {
		parent := path[len(path)-1]
		level = stackedOn(rows, parent.ID)
	}
	if !containsTask(level, row.ID) {
		level = append(level, row)
	}
	bottom := row
	if len(path) > 0 {
		bottom = path[0]
	}
	base := ""
	if bottom.BaseRef != "" && !isSHA(bottom.BaseRef) {
		base = bottom.BaseRef
	}
	return stackData{path: path, level: level, kids: kids, base: base}, true
}

func isMergedTask(task state.Task) bool {
	return task.PR != nil && task.PR.Lifecycle == "merged"
}

func bottomUnmerged(stack stackData, taskID string) (state.Task, bool) {
	line := stack.path
	for _, n := range stack.level {
		if n.ID == taskID {
			line = append(append([]state.Task{}, stack.path...), n)
			break
		}
	}
	for _, n := range line {
		if !isMergedTask(n) {
			return n, true
		}
	}
	if len(stack.kids) == 1 && !isMergedTask(stack.kids[0]) {
		return stack.kids[0], true
	}
	return state.Task{}, false
}

func taskFromBridge(row bridge.TaskRow) state.Task {
	var status *state.Status
	if row.RowStatus != nil {
		status = &state.Status{
			Kind: row.RowStatus.Kind, Reason: row.RowStatus.Reason,
			AutoResumes: row.RowStatus.AutoResumes, Since: row.RowStatus.Since,
		}
	}
	return state.Task{
		ID: row.ID, Title: row.Title, Label: row.Label, Branch: row.Branch, Repo: row.Repo,
		Kind: row.Kind, Status: row.Status, Group: row.Group, Pinned: row.Pinned,
		Routine: row.Routine, Archived: row.Archived, NoProject: row.NoProject,
		ParentTaskID: row.ParentTaskID, Connector: row.Connector, Deleting: row.Deleting,
		CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, RowStatus: status,
	}
}

func statusLook(status *state.Status) string {
	if status == nil {
		return "idle"
	}
	switch status.Kind {
	case "busy", "running":
		return "working"
	case "needs-input":
		return "waiting"
	case "attention":
		if status.Reason == "rate_limited" && status.AutoResumes {
			return "paused"
		}
		return "error"
	case "unseen":
		return "done"
	}
	return "idle"
}

func statusGlyphColor(p theme.Palette, look string) s.Color {
	switch look {
	case "working":
		return p.Info
	case "waiting":
		return p.Warning
	case "error":
		return p.Error
	case "done":
		return p.Success
	default:
		return p.Muted
	}
}

func staticStatusLevels(look string) [9]float32 {
	var levels [9]float32
	for i := range levels {
		levels[i] = 0.12
	}
	dist := [9]float64{1.414, 1, 1.414, 1, 0, 1, 1.414, 1, 1.414}
	switch look {
	case "working":
		for i, d := range dist {
			t := -d * 0.3
			levels[i] = float32(0.35 + 0.65*(0.5+0.5*math.Cos(2*math.Pi*t/1.2)))
		}
	case "waiting":
		for i := range levels {
			levels[i] = 1
		}
	case "paused":
		for _, i := range []int{0, 3, 6, 2, 5, 8} {
			levels[i] = 1
		}
	case "error":
		for _, i := range []int{0, 4, 8, 2, 6} {
			levels[i] = 1
		}
	case "done":
		for _, i := range []int{3, 7, 5, 2} {
			levels[i] = 1
		}
	case "idle":
		for _, i := range []int{1, 2, 5, 8, 7, 6, 3, 0} {
			levels[i] = 0.6
		}
	}
	return levels
}

func statusGlyph(app *state.App, status *state.Status) ui.Element {
	return ui.Box().Style(
		s.Width(11), s.Height(11), s.NoShrink(true),
		s.TextColor(func() s.Color { return statusGlyphColor(app.Palette.Get(), statusLook(status)) }),
	).Draw(func(p *ui.Painter, r ui.Rect) {
		look := statusLook(status)
		color := statusGlyphColor(app.Palette.Peek(), look)
		levels := staticStatusLevels(look)
		ox := r.X + (r.W-11)/2
		oy := r.Y + (r.H-11)/2
		for i, level := range levels {
			if level <= 0 {
				continue
			}
			col, row := float32(i%3), float32(i/3)
			p.Fill(ui.Rect{X: ox + col*4, Y: oy + row*4, W: 3, H: 3}, color.Alpha(level), 1.5)
		}
	})
}

func stackArrow(app *state.App, sz theme.TypeScale) ui.Element {
	return icons.Icon("arrow-left").Style(
		s.Width(func() float32 { return sz.Meta() }), s.Height(func() float32 { return sz.Meta() }), s.NoShrink(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func stackPill(app *state.App, sz theme.TypeScale, key string, task state.Task, current bool, onOpen func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Row().Style(
		s.Height(24), s.Gap(4), s.Align(s.Center), s.Shrink(1), s.MinWidth(0), s.Cursor(s.CursorPointer),
	).OnHover(hovered.Set).OnClick(onOpen).Key(key).Role(ui.RoleButton).
		Label(func() string { return task.Name() }).Tooltip(func() string { return task.Title }).Children(func() {
		statusGlyph(app, task.RowStatus)
		ui.Text(func() string { return task.Name() }).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
			s.MaxWidth(192), s.Shrink(1), s.MinWidth(0),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if current {
					return p.Accent.Mix(p.Ink, 0.15)
				}
				if hovered.Get() {
					return p.Ink
				}
				return p.Muted
			}),
		)
		if task.PR != nil && task.PR.Lifecycle == "merged" {
			icons.Icon("check").Style(
				s.Width(func() float32 { return sz.Meta() }), s.Height(func() float32 { return sz.Meta() }),
				s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Accent }),
			)
		} else if task.PR != nil && task.PR.Number > 0 {
			ui.Text("PR").Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
}

func openTask(app *state.App, id string) func() {
	return func() { app.Post(func() { app.Select(id) }) }
}

func stackNode(app *state.App, sz theme.TypeScale, stack stackData, taskID string, node state.Task) ui.Element {
	if node.ID == taskID && len(stack.kids) > 0 {
		return ui.Row().Style(s.Gap(16), s.Align(s.Center), s.Shrink(1), s.MinWidth(0)).Children(func() {
			stackPill(app, sz, "session:"+node.ID, node, true, openTask(app, node.ID))
			stackArrow(app, sz)
			stackGroup(app, sz, stack, stack.kids, taskID)
		})
	}
	return stackPill(app, sz, "session:"+node.ID, node, node.ID == taskID, openTask(app, node.ID))
}

func stackGroup(app *state.App, sz theme.TypeScale, stack stackData, nodes []state.Task, taskID string) ui.Element {
	if len(nodes) == 1 {
		return stackNode(app, sz, stack, taskID, nodes[0])
	}
	subtle := func(text string) ui.Element {
		return ui.Text(text).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.NoShrink(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	}
	return ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Shrink(1), s.MinWidth(0)).Children(func() {
		subtle("{")
		for i, n := range nodes {
			idx, node := i, n
			ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Shrink(1), s.MinWidth(0)).Children(func() {
				if idx > 0 {
					subtle("|")
				}
				stackNode(app, sz, stack, taskID, node)
			})
		}
		subtle("}")
	})
}

func landBottomButton(app *state.App, sz theme.TypeScale, task state.Task) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(24), s.Padding(0, 8), s.Radius(6),
		s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true), s.Cursor(s.CursorPointer),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() {
				return p.LineActive
			}
			return p.Line
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() {
				return p.Hover
			}
			return p.Surface
		}),
	).OnHover(hovered.Set).OnClick(func() { landTask(app, task) }).
		Key("session-land").Role(ui.RoleButton).
		Label(func() string { return i18n.T("shell.landBottom") }).
		Tooltip(func() string { return i18n.T("shell.landTooltip") }).Children(func() {
		ui.Text(func() string { return i18n.T("shell.landBottom") }).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func landTask(app *state.App, task state.Task) {
	go func() {
		confirm, err := mygo.Dialog.Message(mygo.MessageOptions{
			Parent:        mygo.CurrentWindow(),
			Type:          mygo.MessageQuestion,
			Title:         desktop.AppName,
			Message:       fmt.Sprintf(i18n.T("shell.landConfirm"), task.Name()),
			Buttons:       []string{i18n.T("shell.cancel"), i18n.T("shell.land")},
			DefaultButton: 1,
			CancelButton:  0,
		})
		if err != nil || confirm.Button != 1 {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		var reply struct {
			Published bool `json:"published"`
		}
		if err := app.Client.Request(ctx, "task.land", map[string]any{"taskId": task.ID}, &reply); err != nil {
			log.Printf("[rove-native] task.land %s: %v", task.ID, desktop.Redact(err.Error()))
			mygo.Dialog.Error(i18n.T("shell.landFailed"), desktop.Redact(kit.ErrorText(err)))
			return
		}
		log.Printf("[rove-native] landed %s", task.ID)
	}()
}

func sessionHeader(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar], panels []feature.Panel) {
	sz := typeScale(app)
	ui.Dynamic(func() {
		id := app.Selected.Get()
		payload := app.Payload.Get()
		if id == "" {
			return
		}
		var task state.Task
		ok := false
		for _, row := range payload.Tasks {
			if row.ID == id {
				task, ok = row, true
				break
			}
		}
		if !ok {
			for _, row := range app.Tasks.Get() {
				if row.ID == id {
					task = taskFromBridge(row)
					ok = true
					break
				}
			}
		}
		if !ok {
			ui.Box().Style(s.Width(s.Fill), s.Height(44))
			return
		}
		bot := task.Connector == "bot" || task.Connector == "bot-chat"
		stack, hasStack := stackData{}, false
		if !bot && len(payload.Tasks) > 0 {
			stack, hasStack = stackOf(payload.Tasks, task)
		}
		ui.Row().Style(
			s.Width(s.Fill), s.Height(44), s.Gap(8), s.Align(s.Center), s.PaddingRight(12),
			s.PaddingLeft(func() float32 {
				if app.SidebarOpen.Get() {
					return 12
				}
				return 112
			}),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			if !bot && hasStack {
				ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(16), s.Align(s.Center)).Children(func() {
					ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(16), s.Align(s.Center)).Children(func() {
						if stack.base != "" {
							ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
								ui.Text(stack.base).Style(
									s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
								stackArrow(app, sz)
							})
						}
						for _, n := range stack.path {
							node := n
							ui.Row().Style(s.Gap(16), s.Align(s.Center), s.NoShrink(true)).Children(func() {
								stackNode(app, sz, stack, id, node)
								stackArrow(app, sz)
							})
						}
						stackGroup(app, sz, stack, stack.level, id)
					})
					if bottom, ok := bottomUnmerged(stack, id); ok && bottom.Machine == nil {
						landBottomButton(app, sz, bottom)
					}
				})
			} else {
				ui.Box().Style(s.Grow(1))
			}
			if _, ok := reg.Page("workspace"); ok {
				wksp.HeaderActions(app, reg)
			}
			panelButtonsFor(app, panels, bot)
		})
	})
}

func SessionHeaderRow(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar]) {
	sessionHeader(app, reg, bar, reg.Panels())
}

func PanelButtons(app *state.App, reg *feature.Registry, bot bool) {
	panelButtonsFor(app, reg.Panels(), bot)
}
