package shell

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/desktop"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func richTask(app *state.App, id string) (state.Task, bool) {
	for _, task := range app.Payload.Get().Tasks {
		if task.ID == id {
			return task, true
		}
	}
	return state.Task{}, false
}

func nodeTasks(app *state.App, list []state.Task, parent string) []state.Task {
	var out []state.Task
	for _, task := range list {
		if task.ParentTaskID == parent && !task.Archived && !task.Deleting && !task.Routine {
			out = append(out, task)
		}
	}
	return out
}

func statusColor(app *state.App, task state.Task) s.Color {
	pal := app.Palette.Get()
	if task.RowStatus != nil {
		switch task.RowStatus.Kind {
		case "running", "busy":
			return pal.Info
		case "needs-input":
			return pal.Warning
		case "attention":
			if task.RowStatus.Reason == "rate_limited" && task.RowStatus.AutoResumes {
				return pal.Muted
			}
			return pal.Error
		case "unseen":
			return pal.Success
		}
	}
	return pal.Muted
}

func sessionPill(app *state.App, key string, task state.Task, current bool, onClick func()) {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	ui.Row().Style(
		s.Height(24), s.Padding(0, 8), s.Radius(999), s.Gap(6), s.Align(s.Center),
		s.Cursor(s.CursorPointer), s.MaxWidth(180),
		s.Background(func() s.Color {
			pal := app.Palette.Get()
			if current {
				return pal.Inset
			}
			if hovered.Get() {
				return pal.Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).
		Label(func() string { return task.Name() }).Tooltip(func() string { return task.Title }).Children(func() {
		ui.Box().Style(s.Width(6), s.Height(6), s.Radius(3), s.NoShrink(true),
			s.Background(statusColor(app, task)))
		ui.Text(func() string { return task.Name() }).Style(
			s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
			s.TextColor(func() s.Color {
				pal := app.Palette.Get()
				if current {
					return pal.Ink
				}
				return pal.Muted
			}),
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
			mygo.Dialog.Error(i18n.T("shell.landFailed"), desktop.Redact(err.Error()))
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
					var rs *state.Status
					if row.RowStatus != nil {
						rs = &state.Status{Kind: row.RowStatus.Kind, Reason: row.RowStatus.Reason, AutoResumes: row.RowStatus.AutoResumes, Since: row.RowStatus.Since}
					}
					task = state.Task{
						ID: row.ID, Title: row.Title, Label: row.Label, Branch: row.Branch, Repo: row.Repo,
						ParentTaskID: row.ParentTaskID, RowStatus: rs,
					}
					ok = true
					break
				}
			}
		}
		if !ok {
			ui.Box().Style(s.Width(s.Fill), s.Height(44))
			return
		}
		parent, hasParent := state.Task{}, false
		for _, row := range payload.Tasks {
			if row.ID == task.ParentTaskID {
				parent, hasParent = row, true
				break
			}
		}
		children := nodeTasks(app, payload.Tasks, task.ID)
		var siblings []state.Task
		if hasParent {
			siblings = nodeTasks(app, payload.Tasks, parent.ID)
		}
		ui.Row().Style(
			s.Width(s.Fill), s.Height(44), s.Gap(8), s.Align(s.Center), s.PaddingRight(12),
			s.PaddingLeft(func() float32 {
				if app.SidebarOpen.Get() {
					return 16
				}
				return 112
			}),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			if hasParent {
				sessionPill(app, "session-parent:"+parent.ID, parent, false, func() {
					app.Post(func() { app.Select(parent.ID) })
				})
				ui.Text("/").Style(s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
			}
			ui.Text(func() string { return task.Name() }).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			switchPills := children
			if len(siblings) > 1 {
				switchPills = siblings
			}
			if len(switchPills) > 0 {
				icons.Icon("chevron-right").Style(s.Width(12), s.Height(12), s.NoShrink(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
				for i, sub := range switchPills {
					if i >= 4 {
						break
					}
					subID := sub.ID
					sessionPill(app, "subsession:"+subID, sub, subID == task.ID, func() {
						app.Post(func() { app.Select(subID) })
					})
				}
			}
			if task.PR != nil {
				pr := task.PR
				prHover := ui.NewSignal(false)
				label := "PR"
				if pr.Number > 0 {
					label = fmt.Sprintf("#%d", pr.Number)
				}
				ui.Row().Style(
					s.Height(24), s.Padding(0, 8), s.Radius(6), s.Gap(4), s.Align(s.Center),
					s.Cursor(s.CursorPointer), s.NoShrink(true),
					s.Background(func() s.Color {
						pal := app.Palette.Get()
						if prHover.Get() {
							return pal.Hover
						}
						return s.Transparent
					}),
				).OnHover(prHover.Set).OnClick(func() {
					if pr.URL != "" {
						go func() {
							if err := desktop.OpenURL(pr.URL); err != nil {
								log.Printf("[rove-native] open PR: %v", err)
							}
						}()
					}
				}).Key("session-pr").Role(ui.RoleButton).Label(func() string {
					if pr.Title != "" {
						return pr.Title
					}
					return label
				}).Children(func() {
					icons.Icon("git-pull-request").Style(s.Width(14), s.Height(14), s.NoShrink(true),
						s.TextColor(func() s.Color {
							pal := app.Palette.Get()
							if pr.Lifecycle == "merged" {
								return pal.Success
							}
							if pr.CheckState == "failing" {
								return pal.Error
							}
							return pal.Accent
						}))
					ui.Text(label).Style(
						s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(theme.BodyLineHeight), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
				if pr.Lifecycle != "merged" {
					ui.Button(func() string { return i18n.T("shell.land") }).Key("session-land").
						Tooltip(func() string { return i18n.T("shell.landTooltip") }).
						OnClick(func() { landTask(app, task) }).
						Style(
							s.Height(24), s.Padding(0, 10), s.Radius(6), s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.FontWeight(s.Medium),
							s.Background(func() s.Color { return app.Palette.Get().Accent }),
							s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
							s.BorderWidth(0),
							s.Hover(s.Background(s.Palette.AccentHover)),
						)
				}
			}
			ui.Box().Style(s.Grow(1), s.MinWidth(0))
			panelButtons(app, panels)
		})
	})
}
