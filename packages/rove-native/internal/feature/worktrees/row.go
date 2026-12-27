package worktrees

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"rove-native/internal/kit"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func rowView(app *state.App, m *Model, row Row, index int) ui.Element {
	sz := kit.Type(app)
	selected := func() bool { return m.at() == index }
	hovered := ui.NewSignal(false)
	el := ui.Column().Key("worktrees-row:" + row.Path).OnClick(func() { m.cursor.Set(index) }).Group().OnHover(hovered.Set)
	el.Style(
		s.Width(s.Fill), s.Padding(8), s.Gap(2), s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if selected() {
				return app.Palette.Get().Menu
			}
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Color{}
		}),
	)
	el.Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.MinHeight(24), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(func() string {
				if row.Branch != "" {
					return row.Branch
				}
				return i18n.T("worktrees.row.detached")
			}).Selectable().Style(
				s.Grow(1), s.MinWidth(0), s.Font(theme.MonoFont), s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			chips(app, row)
			ui.Row().Style(
				s.NoShrink(true), s.Gap(2), s.Align(s.Center),
				s.Opacity(func() float32 {
					if selected() {
						return 1
					}
					return 0
				}),
				s.GroupHover(s.Opacity(1)), s.FocusWithin(s.Opacity(1)),
			).Children(func() {
				if row.TaskID != "" {
					label := func() string { return i18n.T("worktrees.land.button") }
					kit.IconButton(app, kit.IconButtonProps{Key: "worktrees-land:" + row.Path, SVG: mergeIcon, IconSize: 14, Label: label, OnClick: func() { requestLand(app, m, row) }})
				}
				label := func() string { return i18n.T("worktrees.delete.button") }
				kit.IconButton(app, kit.IconButtonProps{Key: "worktrees-delete:" + row.Path, SVG: trashIcon, IconSize: 14, Label: label, OnClick: func() { m.requestDelete(row) }})
			})
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Text(row.Path).Selectable().Style(
				s.Grow(1), s.MinWidth(0), s.Font(theme.MonoFont), s.FontSize(sz.Meta), s.SingleLine(true), muted(app),
			)
			if row.CreatedAtMs > 0 {
				ui.Text(func() string { return tf("worktrees.row.created", "ago", i18n.Ago(int64(row.CreatedAtMs))) }).Style(
					s.NoShrink(true), s.FontSize(sz.Meta), muted(app),
				)
			}
		})
	})
	return el
}

type chipTone int

const (
	chipMuted chipTone = iota
	chipAccent
	chipSuccess
	chipWarning
)

func chips(app *state.App, row Row) {
	if row.RoveManaged {
		chip(app, "worktrees.badge.roveManaged", "", chipMuted)
	}
	switch {
	case row.Dirty == nil:
		chip(app, "worktrees.badge.dirtyUnknown", "", chipMuted)
	case *row.Dirty:
		chip(app, "worktrees.badge.dirty", "", chipWarning)
	}
	switch {
	case row.BranchOnRemote == nil:
		chip(app, "worktrees.badge.remoteUnknown", "", chipMuted)
	case *row.BranchOnRemote:
		chip(app, "worktrees.badge.remoteOn", "", chipSuccess)
	default:
		chip(app, "worktrees.badge.remoteOff", "", chipWarning)
	}
	if row.VerdictReason == "" || row.VerdictReason == "dirty" || row.VerdictReason == "fresh" {
		return
	}
	kind := chipAccent
	switch row.Verdict {
	case "merged":
		kind = chipSuccess
	case "stale":
		kind = chipWarning
	}
	chip(app, "worktrees.verdict."+row.VerdictReason, row.VerdictReason, kind)
}

func chip(app *state.App, key, fallback string, kind chipTone) {
	sz := kit.Type(app)
	ui.Text(func() string {
		if label := i18n.T(key); label != key {
			return label
		}
		return fallback
	}).Style(
		s.NoShrink(true), s.SingleLine(true), s.FontSize(sz.Meta),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			switch kind {
			case chipAccent:
				return p.Accent.Mix(p.Ink, 0.15)
			case chipSuccess:
				return p.Success.Mix(p.Ink, 0.15)
			case chipWarning:
				return p.Warning.Mix(p.Ink, 0.15)
			}
			return p.Muted
		}),
	)
}
