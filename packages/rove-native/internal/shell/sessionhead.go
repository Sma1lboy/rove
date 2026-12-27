package shell

import (
	"rove-native/internal/kit"
	"sort"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/feature/sessions"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/statusdots"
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

func statusGlyph(app *state.App, status *state.Status) ui.Element {
	look, since := statusdots.Idle, 0.0
	if status != nil {
		look, since = statusdots.LookOf(status.Kind, status.Reason, status.AutoResumes), status.Since
	}
	return statusdots.View(app, ui.Current(), func() statusdots.Look { return look }, func() float64 { return since }, 11, 3, 1)
}

func stackArrow(app *state.App, sz theme.TypeScale) ui.Element {
	return icons.Icon("arrow-left").Style(
		s.Width(func() float32 { return sz.Meta() }), s.Height(func() float32 { return sz.Meta() }), s.NoShrink(true),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func stackPill(app *state.App, sz theme.TypeScale, key string, task state.Task, current bool, onOpen func()) ui.Element {
	hovered := ui.NewSignal(false)
	pill := ui.Row().Style(
		s.Height(24), s.Gap(4), s.Align(s.Center), s.NoShrink(true), s.Cursor(s.CursorPointer),
	).OnHover(hovered.Set).OnClick(onOpen).Key(key).Role(ui.RoleButton).
		Label(func() string { return task.Name() }).Tooltip(func() string { return task.Title }).Children(func() {
		statusGlyph(app, task.RowStatus)
		ui.Text(func() string { return task.Name() }).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
			s.MaxWidth(192),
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
	if current {
		pill.ScrollIntoView(ui.ScrollIntoViewOptions{NearestContainer: true})
	}
	return pill
}

func openTask(app *state.App, id string) func() {
	return func() { app.Post(func() { app.Select(id) }) }
}

func stackNode(app *state.App, sz theme.TypeScale, stack stackData, taskID string, node state.Task) ui.Element {
	if node.ID == taskID && len(stack.kids) > 0 {
		return ui.Row().Style(s.Gap(16), s.Align(s.Center), s.NoShrink(true)).Children(func() {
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
	return ui.Row().Style(s.Gap(8), s.Align(s.Center), s.NoShrink(true)).Children(func() {
		subtle("{")
		for i, n := range nodes {
			idx, node := i, n
			ui.Row().Style(s.Gap(8), s.Align(s.Center), s.NoShrink(true)).Children(func() {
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
	).OnHover(hovered.Set).OnClick(func() { sessions.Land(app, task.ID) }).
		Key("session-land").Role(ui.RoleButton).
		Label(func() string { return i18n.T("shell.landBottom") }).
		Tooltip(func() string { return i18n.T("shell.landTooltip") }).Children(func() {
		ui.Text(func() string { return i18n.T("shell.landBottom") }).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func strip(app *state.App, sz theme.TypeScale, tasks []state.Task, task state.Task) (func(), bool) {
	if task.GroupID != "" || task.Connector == "bot" || task.Connector == "bot-chat" {
		return nil, false
	}
	stack, ok := stackOf(tasks, task)
	if !ok {
		return nil, false
	}
	return func() {
		ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(16), s.Align(s.Center)).Children(func() {
			ui.Row().Style(s.Grow(1), s.MinWidth(0), s.Gap(16), s.Align(s.Center), s.Overflow(s.ScrollX)).Scrollbars(false).Children(func() {
				if stack.base != "" {
					ui.Row().Style(s.Gap(4), s.Align(s.Center), s.NoShrink(true)).Children(func() {
						ui.Text(stack.base).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
						stackArrow(app, sz)
					})
				}
				for _, node := range stack.path {
					ui.Row().Style(s.Gap(16), s.Align(s.Center), s.NoShrink(true)).Children(func() {
						stackNode(app, sz, stack, task.ID, node)
						stackArrow(app, sz)
					})
				}
				stackGroup(app, sz, stack, stack.level, task.ID)
			})
			if bottom, ok := bottomUnmerged(stack, task.ID); ok && bottom.Machine == nil {
				landBottomButton(app, sz, bottom)
			}
		})
	}, true
}

func payloadTask(tasks []state.Task, id string) (state.Task, bool) {
	for _, row := range tasks {
		if row.ID == id {
			return row, true
		}
	}
	return state.Task{}, false
}

// StackLead fills the room left of the workspace's tab strip with the stacked-PR strip.
func StackLead(app *state.App, taskID string) {
	sz := kit.Type(app)
	bar := ui.Current().TitleBar()
	ui.Row().Style(
		s.Grow(1), s.MinWidth(0), s.Height(s.Fill), s.Align(s.Center),
		s.PaddingLeft(func() float32 {
			if app.SidebarOpen.Get() {
				return 4
			}
			return collapsedInset(bar.Get()) - 4
		}),
	).DragWindow().Children(func() {
		ui.Dynamic(func() {
			tasks := app.Payload.Get().Tasks
			if task, ok := payloadTask(tasks, taskID); ok {
				if view, ok := strip(app, sz, tasks, task); ok {
					view()
				}
			}
		})
	})
}

func HasStack(app *state.App, taskID string) bool {
	tasks := app.Payload.Get().Tasks
	task, ok := payloadTask(tasks, taskID)
	if !ok {
		return false
	}
	_, ok = strip(app, kit.Type(app), tasks, task)
	return ok
}

func floatingButtons(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar]) {
	ui.Row().Style(
		s.Position(s.Absolute), s.Top(8), s.Height(32), s.Align(s.Center), s.Radius(8), s.ZIndex(6),
		s.Right(func() float32 {
			if app.RightPanel.Get() == "" {
				return 4 + bar.Get().Right
			}
			return 4
		}),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Dynamic(func() {
			task, _ := payloadTask(app.Payload.Get().Tasks, app.Selected.Get())
			PanelButtons(app, reg, task.Connector == "bot" || task.Connector == "bot-chat")
		})
	})
}

func sessionHeader(app *state.App, reg *feature.Registry, bar *ui.Signal[ui.TitleBar]) {
	sz := kit.Type(app)
	app.HeaderStrip = func() bool {
		tasks := app.Payload.Get().Tasks
		task, ok := payloadTask(tasks, app.Selected.Get())
		if !ok {
			return false
		}
		_, ok = strip(app, sz, tasks, task)
		return ok
	}
	ui.Dynamic(func() {
		id := app.Selected.Get()
		tasks := app.Payload.Get().Tasks
		if id == "" {
			return
		}
		task, ok := payloadTask(tasks, id)
		if !ok {
			for _, row := range app.Tasks.Get() {
				if row.ID == id {
					task, ok = taskFromBridge(row), true
					break
				}
			}
		}
		if !ok {
			ui.Box().Style(s.Width(s.Fill), s.Height(44))
			return
		}
		ui.Row().Style(
			s.Width(s.Fill), s.Height(44), s.Gap(8), s.Align(s.Center), s.NoShrink(true),
			s.PaddingRight(func() float32 {
				if app.RightPanel.Get() == "" {
					return 4 + bar.Get().Right
				}
				return 4
			}),
			s.PaddingLeft(func() float32 {
				if app.SidebarOpen.Get() {
					return 8
				}
				return collapsedInset(bar.Get())
			}),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).DragWindow().Children(func() {
			if view, ok := strip(app, sz, tasks, task); ok {
				view()
			} else {
				ui.Box().Style(s.Grow(1))
			}
			PanelButtons(app, reg, task.Connector == "bot" || task.Connector == "bot-chat")
		})
	})
}
