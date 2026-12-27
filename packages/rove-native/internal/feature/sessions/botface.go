package sessions

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func avatarPose(pose BotPose) avatar.Pose {
	switch pose {
	case BotWorking:
		return avatar.Working
	case BotWaiting:
		return avatar.Waiting
	case BotDone:
		return avatar.Done
	case BotFailed:
		return avatar.Failed
	case BotAsleep:
		return avatar.Asleep
	default:
		return avatar.Idle
	}
}

func botAvatar(app *state.App, faces botFaces, task bridge.TaskRow, look Look) {
	pose := botPose(task, look)
	img, own := avatarImage(faces, task.ID, pose)
	ui.Box().Style(s.Width(32), s.Height(32), s.NoShrink(true)).Children(func() {
		if img != nil {
			src := img
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.Width(32), s.Height(32))
		} else {
			face := faces[task.ID]
			avatar.View(avatar.Props{
				Repo:  task.Repo,
				Look:  face.look,
				Pose:  avatarPose(pose),
				Size:  32,
				Ring:  app.Palette.Peek().Sidebar,
				Still: true,
			})
		}
		showBadge := pose != BotIdle && !own && (img != nil || pose == BotWaiting || pose == BotFailed)
		if showBadge {
			botBadge(app, pose)
		}
	})
}

func botAvatarSmall(app *state.App, faces botFaces, task bridge.TaskRow) {
	id := task.ID
	if isConversationRow(task) && task.ParentTaskID != "" {
		id = task.ParentTaskID
	}
	img, _ := avatarImage(faces, id, BotIdle)
	ui.Box().Style(
		s.Width(18), s.Height(18), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
		s.MarginLeft(-1), s.MarginRight(-1),
	).Children(func() {
		if img != nil {
			src := img
			ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.Width(18), s.Height(18))
		} else {
			face := faces[id]
			avatar.View(avatar.Props{
				Repo:  task.Repo,
				Look:  face.look,
				Pose:  avatar.Idle,
				Size:  18,
				Ring:  app.Palette.Peek().Sidebar,
				Still: true,
			})
		}
	})
}

func botBadge(app *state.App, pose BotPose) {
	icon := "check"
	switch pose {
	case BotWorking:
		icon = "device-laptop"
	case BotWaiting:
		icon = "question-mark"
	case BotDone:
		icon = "check"
	case BotFailed:
		icon = "exclamation-mark"
	case BotAsleep:
		icon = "zzz"
	}
	ui.Box().Style(
		s.Position(s.Absolute), s.Top(-1), s.Right(-1), s.Width(12), s.Height(12), s.Radius(999),
		s.Align(s.Center), s.Justify(s.Center),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			switch pose {
			case BotWaiting:
				return p.Warning
			case BotDone:
				return p.Success
			case BotFailed:
				return p.Error
			default:
				return p.Muted
			}
		}),
	).Children(func() {
		icons.Icon(icon).Style(
			s.Width(8), s.Height(8),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
		)
	})
}
