package inbox

import (
	"fmt"
	"math"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func toneColor(app *state.App, tone string) s.Color {
	p := app.Palette.Get()
	switch tone {
	case "success":
		return p.Success
	case "warning":
		return p.Warning
	case "attention":
		return p.Error
	default:
		return p.Subtle
	}
}

func iconAction(app *state.App, key, iconName, label string, active bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(26), s.Height(26), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if active {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).
		OnHover(hovered.Set).OnClick(onClick).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if active {
					return p.Accent
				}
				if hovered.Get() {
					return p.Ink
				}
				return p.Muted
			}),
		)
	})
}

func linkButton(app *state.App, key, label string, onClick func(), color any) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Padding(4, 6), s.Radius(6), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).OnHover(hovered.Set).OnClick(onClick).Children(func() {
		ui.Text(label).Style(
			s.FontSize(12),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				switch c := color.(type) {
				case s.Color:
					return c
				case func() s.Color:
					return c()
				}
				if hovered.Get() {
					return p.Ink
				}
				return p.Accent
			}),
		)
	})
}

func primaryPill(app *state.App, key, label string, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Height(30), s.Padding(0, 14), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if hovered.Get() {
				return p.AccentHover
			}
			return p.Accent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).OnHover(hovered.Set).OnClick(onClick).Children(func() {
		ui.Text(label).Style(
			s.FontSize(12), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
		)
	})
}

func botPose(t *Task, asks int) avatar.Pose {
	if t == nil {
		return avatar.Idle
	}
	if asks > 0 || (t.RowStatus != nil && t.RowStatus.Kind == "needs-input") {
		return avatar.Waiting
	}
	if t.RowStatus != nil {
		switch t.RowStatus.Kind {
		case "running":
			return avatar.Working
		case "busy":
			if t.RowStatus.Reason != "deleting" {
				return avatar.Working
			}
		case "unseen":
			return avatar.Done
		case "attention":
			if t.RowStatus.Reason == "rate_limited" && !t.RowStatus.AutoResumes {
				return avatar.Failed
			}
			if t.RowStatus.Reason == "rate_limited" {
				return avatar.Asleep
			}
			return avatar.Failed
		}
	}
	if t.Status == "error" {
		return avatar.Failed
	}
	return avatar.Idle
}

func compactAge(ms float64) string {
	sec := math.Max(0, math.Round(ms/1000))
	if sec < 60 {
		return fmt.Sprintf("%.0fs", sec)
	}
	m := math.Round(sec / 60)
	if m < 60 {
		return fmt.Sprintf("%.0fm", m)
	}
	h := math.Round(m / 60)
	if h < 48 {
		return fmt.Sprintf("%.0fh", h)
	}
	return fmt.Sprintf("%.0fd", math.Round(h/24))
}
