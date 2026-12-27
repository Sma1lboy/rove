package bots

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/archiveflow"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func listStateLabel(task Task, asks int) (string, func(theme.Palette) s.Color) {
	muted := listMuted
	row := task.RowStatus
	if task.Deleting || row != nil && row.Kind == "busy" && row.Reason == "deleting" {
		return listT("deleting"), muted
	}
	mood := botMood(task, asks)
	label := ""
	switch mood {
	case ActionWaiting:
		label = listT("waiting")
	case ActionWorking:
		label = listT("working")
	}
	broken := row != nil && row.Kind == "attention" || task.Status == "error"
	reason := ""
	resumes := false
	if row != nil {
		reason, resumes = row.Reason, row.AutoResumes
	}
	if label == "" && broken {
		switch reason {
		case "rate_limited":
			label = listT("troubleUsage")
			if resumes {
				label = listT("troubleUsageResumes")
			}
		case "dead":
			label = listT("troubleStopped")
		case "restored":
			label = listT("troubleRestored")
		case "delete_failed":
			label = listT("troubleDelete")
		default:
			label = listT("troubleFailed")
		}
	}
	switch {
	case broken && !isRunning(task):
		if reason == "restored" || reason == "rate_limited" && resumes {
			return label, func(p theme.Palette) s.Color { return p.Warning }
		}
		return label, func(p theme.Palette) s.Color { return p.Error }
	case mood == ActionWaiting:
		return label, func(p theme.Palette) s.Color { return p.Warning }
	case mood == ActionWorking:
		return label, func(p theme.Palette) s.Color { return p.Accent }
	}
	return label, muted
}

func listRow(app *state.App, m *Model, task Task, hidden, last bool) {
	sz := kit.Type(app)
	asks := m.asksOf(task)
	row := ui.Row().Key("botlist-row-"+task.ID).Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8), s.NoShrink(true))
	if !last {
		row.Style(s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }))
	}
	row.Children(func() {
		main := ui.Row().Key("botlist-open-"+task.ID).Style(s.Grow(1), s.MinWidth(0), s.Align(s.Center), s.Gap(12), s.PaddingY(11), s.PaddingX(4))
		if !hidden {
			listPress(main, func() { app.Select(task.ID) }).Label(task.Name())
			main.Style(listHover(app, 8, nil), s.Pressed(s.Scale(0.99)), listTransition(120_000_000))
		}
		main.Children(func() {
			botAvatar(app, m, task, 48, false)
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
					listStr(app, task.Name(), sz.Title, listInk, s.FontWeight(s.Bold), s.SingleLine(true), s.Shrink(1))
					listRowState(app, task, asks)
				})
				if detail := botDetails(task); detail != "" {
					listStr(app, detail, sz.Meta, listMuted, s.SingleLine(true)).Tooltip(detail)
				}
			})
		})
		if hidden {
			kit.IconButton(app, kit.IconButtonProps{Key: "botlist-show-" + task.ID, SVG: listArchiveOff, IconSize: 14,
				Label:   func() string { return listT("showBot") },
				OnClick: func() { archiveflow.Open(app, task.ID) }})
			return
		}
		listMenuButton(app, m, task)
	})
}

func listRowState(app *state.App, task Task, asks int) {
	sz := kit.Type(app)
	label, tone := listStateLabel(task, asks)
	if label == "" {
		return
	}
	text := listStr(app, label, sz.Meta, tone, s.SingleLine(true), s.NoShrink(true))
	if asks == 0 {
		return
	}
	text.Style(s.DottedUnderline(true), s.Cursor(s.CursorPointer)).Tooltip(listT("asksOpen"))
	listPress(text, func() {
		app.InboxBot.Set(task.ID)
		app.Page.Set("inbox")
	})
}

func listMenuButton(app *state.App, m *Model, task Task) {
	label := func() string { return listT("actions", "name", task.Name()) }
	el := ui.Box().Key("botlist-menu-"+task.ID).Style(
		s.Width(28), s.Height(28), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
		listHover(app, 999, nil),
	).PopoverMenuButton(func(menu *ui.Menu) { listFillMenu(menu, listMenuSections(app, m, task)) })
	el.Role(ui.RoleButton).Label(label).Tooltip(label).Children(func() {
		listIcon(app, "dots", 14)
	})
}

func listTryRole(app *state.App, m *Model, l *listState, p Payload) {
	sz := kit.Type(app)
	id := listRoleToTry(p)
	if id == "" {
		return
	}
	name := listPeek("role_" + id)
	ui.Row().Key("botlist-try").Style(
		s.Width(s.Fill), s.MarginTop(16), s.Padding(15), s.Gap(12), s.Align(s.Center), s.Radius(12), s.NoShrink(true),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
	).Children(func() {
		listFace(app, id, listLooks[id], 32)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			listStr(app, listT("tryRole", "name", name), sz.Body, listInk, s.FontWeight(s.Medium))
			listStr(app, listT("quoted", "text", listT("ask_"+id)), sz.Meta, listMuted, s.SingleLine(true))
		})
		listButton(app, "botlist-seeroles", func() string { return listT("seeRoles") }, kit.Neutral, false, nil, func() { l.browsing.Set(true) })
	})
}
