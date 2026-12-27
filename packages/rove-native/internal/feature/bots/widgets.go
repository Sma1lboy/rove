package bots

import (
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func inputStyle(app *state.App) s.Attr {
	return s.Of(
		s.Height(34), s.Padding(0, 10), s.Radius(8), s.FontSize(kit.Type(app).Body),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func botAvatar(app *state.App, m *Model, task Task, size float32, lively bool) ui.Element {
	pose := botPose(task, m.asksOf(task))
	if src, ok := m.avatarImage(task.ID, poseKey(pose)); ok {
		return ui.Box().Style(s.Width(size), s.Height(size)).Children(func() {
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Cover).Style(s.Width(size), s.Height(size), s.Radius(size/2))
		})
	}
	if task.ParentTaskID != "" {
		if src, ok := m.avatarImage(task.ParentTaskID, poseKey(pose)); ok {
			return ui.Box().Style(s.Width(size), s.Height(size)).Children(func() {
				ui.Image(func() ui.ImageSource { return src }).Fit(ui.Cover).Style(s.Width(size), s.Height(size), s.Radius(size/2))
			})
		}
	}
	return avatar.View(botAvatarProps(app, m, task, size, lively))
}

func botAvatarProps(app *state.App, m *Model, task Task, size float32, lively bool) avatar.Props {
	look := m.Look(task.ID)
	if lookEmpty(look) && task.ParentTaskID != "" {
		look = m.Look(task.ParentTaskID)
	}
	props := avatar.Props{
		Repo:   task.Repo,
		Look:   look,
		Pose:   botPose(task, m.asksOf(task)),
		Size:   size,
		Ring:   app.Palette.Peek().Paper,
		Muted:  app.Palette.Peek().Muted,
		NoNap:  task.BotSaid != nil && task.BotSaid.Quiet && botAction(task.RowStatus, m.asksOf(task)) == ActionWorking,
		Lively: lively,
		Follow: lively,
	}
	if task.RowStatus != nil && task.RowStatus.Since > 0 {
		props.Start = time.UnixMilli(int64(task.RowStatus.Since))
	}
	return props
}

func lookEmpty(look avatar.Look) bool {
	return look.Shape == "" && look.Color == "" && look.Face == "" && look.Character == "" && look.Hair == "" && len(look.Acc) == 0
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		b[i] = '-'
	}
	return string(b[i:])
}

func truncateRunes(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}
