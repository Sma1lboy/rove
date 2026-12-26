package bots

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

func iconButton(app *state.App, key, iconName, label string, active func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	isActive := func() bool { return active != nil && active() }
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if isActive() {
				return p.AccentSoft
			}
			if hovered.Get() {
				return p.Hover
			}
			return s.Transparent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).OnHover(hovered.Set).OnClick(onClick).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if isActive() {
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

func pill(app *state.App, key, label string, primary bool, disabled func() bool, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	isDisabled := func() bool { return disabled != nil && disabled() }
	return ui.Box().Style(
		s.Height(30), s.Padding(0, 12), s.Radius(999), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.BorderColor(func() s.Color {
			p := app.Palette.Get()
			if primary {
				return s.Transparent
			}
			return p.Line
		}),
		s.Opacity(func() float32 {
			if isDisabled() {
				return 0.5
			}
			return 1
		}),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if primary {
				if isDisabled() {
					return p.Inset
				}
				if hovered.Get() {
					return p.AccentHover
				}
				return p.Accent
			}
			if hovered.Get() && !isDisabled() {
				return p.Hover
			}
			return p.Inset
		}),
	).Key(key).Role(ui.RoleButton).Label(label).Tooltip(label).OnHover(hovered.Set).OnClick(func() {
		if isDisabled() {
			return
		}
		onClick()
	}).Children(func() {
		ui.Text(label).Style(
			s.FontSize(12), s.FontWeight(s.Medium),
			s.TextColor(func() s.Color {
				p := app.Palette.Get()
				if primary {
					if isDisabled() {
						return p.Subtle
					}
					return p.Paper
				}
				return p.Ink
			}),
		)
	})
}

func linkButton(app *state.App, key, label string, onClick func()) ui.Element {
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
			s.FontSize(12), s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Accent
			}),
		)
	})
}

func inputStyle(app *state.App) s.Attr {
	return s.Of(
		s.Height(34), s.Padding(0, 10), s.Radius(8), s.FontSize(13),
		s.TextColor(app.Palette.Get().Ink),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func areaStyle(app *state.App, minH, maxH float32) s.Attr {
	return s.Of(
		s.MinHeight(minH), s.MaxHeight(maxH), s.Padding(8, 10), s.Radius(8),
		s.FontSize(13), s.LineHeight(1.45),
		s.TextColor(app.Palette.Get().Ink),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func textInput(app *state.App, sig *ui.Signal[string], key, label, placeholder string, onEnter func()) ui.Element {
	el := ui.TextInput(sig).Placeholder(func() string { return placeholder })
	if onEnter != nil {
		el.OnSubmit(onEnter)
	}
	return el.Style(inputStyle(app)).Key(key).Label(func() string { return label })
}

func textArea(app *state.App, sig *ui.Signal[string], key, label, placeholder string, minLines, maxLines int, maxH float32, onKey func(ui.TextKey) bool) ui.Element {
	el := ui.TextArea(sig).Lines(minLines, maxLines).Placeholder(func() string { return placeholder })
	if onKey != nil {
		el.OnTextKey(onKey)
	}
	return el.Style(areaStyle(app, 34, maxH)).Key(key).Label(func() string { return label })
}

func switchRow(app *state.App, key, label, hint string, sig *ui.Signal[bool]) ui.Element {
	return ui.Row().Style(
		s.Width(s.Fill), s.Padding(8, 10), s.Gap(12), s.Align(s.Center),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(1)).Children(func() {
			ui.Text(label).Style(s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Ink }))
			if hint != "" {
				ui.Text(hint).Style(s.FontSize(12), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			}
		})
		ui.Switch(sig, "").Key(key + "-switch").Label(label)
	})
}

func sectionTitle(app *state.App, text string) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(11), s.FontWeight(s.Semibold), s.Padding(12, 2, 4, 2),
		s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
	)
}

func errorLine(app *state.App, text string) ui.Element {
	if text == "" {
		return ui.Box()
	}
	return ui.Text(text).Style(
		s.FontSize(12), s.Wrap(true), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
	)
}

func cardStyle(app *state.App) s.Attr {
	return s.Of(
		s.Width(s.Fill), s.Padding(12), s.Radius(10), s.Gap(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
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
		Lively: lively,
		Follow: lively,
	}
	if task.RowStatus != nil && task.RowStatus.Since > 0 {
		props.Start = time.UnixMilli(int64(task.RowStatus.Since))
	}
	return avatar.View(props)
}

func lookEmpty(look avatar.Look) bool {
	return look.Shape == "" && look.Color == "" && look.Face == "" && look.Character == "" && look.Hair == "" && len(look.Acc) == 0
}

func botNameOr(member GroupMember, tasks []Task) string {
	if member.Name != "" {
		return member.Name
	}
	for _, t := range tasks {
		if t.ID == member.TaskID {
			return t.Name()
		}
	}
	return member.Handle
}

func tsLabel(ms float64, now float64) string {
	if ms <= 0 {
		return ""
	}
	return compactAge(now - ms)
}

func compactAge(ms float64) string {
	sec := ms / 1000
	if sec < 0 {
		sec = 0
	}
	if sec < 60 {
		return itoa(int(sec+0.5)) + "s"
	}
	m := sec / 60
	if m < 60 {
		return itoa(int(m+0.5)) + "m"
	}
	h := m / 60
	if h < 48 {
		return itoa(int(h+0.5)) + "h"
	}
	return itoa(int(h/24+0.5)) + "d"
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

func firstNonEmpty(lines ...string) string {
	for _, l := range lines {
		if strings.TrimSpace(l) != "" {
			return strings.TrimSpace(l)
		}
	}
	return ""
}
