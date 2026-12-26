package worktrees

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/landflow"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "worktrees",
		Title: func() string { return i18n.Peek("worktrees.title") },
		Icon:  "git-pull-request",
		View:  View,
	})
}

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func View(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	m.ensure(app)
	ui.Shortcut(0, ui.KeyDown, func() { m.moveCursor(1) })
	ui.Shortcut(0, ui.KeyUp, func() { m.moveCursor(-1) })
	ui.Shortcut(0, ui.KeyJ, func() { m.moveCursor(1) })
	ui.Shortcut(0, ui.KeyK, func() { m.moveCursor(-1) })
	ui.Shortcut(0, ui.KeyD, func() {
		if row, ok := m.cursorRow(); ok {
			m.requestDelete(row)
		}
	})
	ui.Shortcut(0, ui.KeyL, func() {
		if row, ok := m.cursorRow(); ok {
			requestLand(app, m, row)
		}
	})
	ui.Shortcut(0, ui.KeyR, func() { m.reload(app) })
	ui.Shortcut(0, ui.KeyQ, func() { app.Page.Set("") })
	ui.Shortcut(0, ui.KeyEscape, func() {
		if m.confirmOn.Peek() {
			m.cancelConfirm()
			return
		}
		app.Page.Set("")
	})
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill),
			s.Background(app.Palette.Get().Paper),
		).Children(func() {
			header(app, m)
			legacyPanel(app, m)
			body(app, m)
		})
	})
	deleteDialog(app, m)
}

func requestLand(app *state.App, m *Model, row Row) {
	if row.TaskID == "" {
		m.toast(i18n.Peek("worktrees.land.noTask"), true)
		return
	}
	landflow.Open(app, landflow.Target{
		TaskID:   row.TaskID,
		Branch:   row.Branch,
		OnLanded: func() { m.reload(app) },
	})
}

func (m *Model) moveCursor(delta int) {
	rows := m.flatten()
	if len(rows) == 0 {
		return
	}
	at := m.cursor.Peek() + delta
	if at < 0 {
		at = 0
	}
	if at >= len(rows) {
		at = len(rows) - 1
	}
	m.cursor.Set(at)
}

func (m *Model) cursorRow() (Row, bool) {
	rows := m.flatten()
	if len(rows) == 0 {
		return Row{}, false
	}
	at := m.cursor.Peek()
	if at < 0 {
		at = 0
	}
	if at >= len(rows) {
		at = len(rows) - 1
	}
	return rows[at], true
}

func header(app *state.App, m *Model) {
	sz := typeScale(app)
	ui.Row().Style(
		s.Width(s.Fill), s.Height(54), s.Padding(0, 24), s.Gap(12), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("worktrees.title") }).Style(
			s.FontSize(sz.Display), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Box().Style(s.Grow(1))
		ui.Show(func() bool { return m.loading.Get() }, func() {
			ui.Text(func() string { return i18n.T("worktrees.loading") }).Style(
				s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {})
		ui.Button(func() string { return i18n.T("worktrees.reload") }).Key("worktrees-reload").
			OnClick(func() { m.reload(app) }).
			Style(s.FontSize(sz.Meta), s.Height(30), s.Padding(0, 12), s.Radius(8))
	})
}

func deleteDialog(app *state.App, m *Model) {
	sz := typeScale(app)
	ui.Dialog(m.confirmOn, func(panel ui.Element) {
		panel.Key("worktrees-delete-dialog").Label(func() string { return m.confirm.Get().Title }).Style(
			s.Width(460), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { m.cancelConfirm() })
		panel.Children(func() {
			ui.Text(func() string { return m.confirm.Get().Title }).Style(
				s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return m.confirm.Get().Body }).Style(
				s.FontSize(sz.Meta), s.Wrap(true), s.LineHeight(1.5),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
				cancel := ui.Button(func() string { return i18n.T("worktrees.cancel") }).
					Key("worktrees-confirm-cancel").OnClick(func() { m.cancelConfirm() })
				cancel.Disabled(func() bool { return m.confirm.Get().Busy })
				cancel.Style(
					s.Height(30), s.Padding(0, 12), s.Radius(8),
					s.FontSize(sz.Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				)
				confirm := ui.Button(func() string { return m.confirm.Get().Action }).
					Key("worktrees-confirm").Label(func() string { return i18n.Peek("worktrees.delete.confirmLabel") }).
					OnClick(func() { m.confirmAction(app) })
				confirm.Disabled(func() bool { return m.confirm.Get().Busy || m.busy.Get() })
				confirm.Style(
					s.Height(30), s.Padding(0, 14), s.Radius(8),
					s.FontSize(sz.Meta), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
					s.Background(func() s.Color { return app.Palette.Get().Error }),
				)
			})
		})
	})
}

func legacyPanel(app *state.App, m *Model) {
	sz := typeScale(app)
	ui.Show(func() bool { return len(m.legacy.Get()) > 0 }, func() {
		ui.Dynamic(func() {
			tasks := m.legacy.Get()
			if len(tasks) == 0 {
				return
			}
			title := fill(i18n.Peek("worktrees.legacy.title"), "count", strconv.Itoa(len(tasks)))
			body := fill(i18n.Peek("worktrees.legacy.body"), "list", m.legacySummary(tasks))
			ui.Column().Style(
				s.Width(s.Fill), s.Padding(12, 24, 12, 24), s.Gap(8),
				s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				ui.Text(title).Style(
					s.FontSize(sz.Title), s.FontWeight(s.Semibold),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				ui.Text(body).Style(
					s.FontSize(sz.Meta), s.LineHeight(1.5), s.Wrap(true), s.MaxWidth(760),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
					never := ui.Button(func() string { return i18n.T("worktrees.legacy.never") }).
						Key("worktrees-legacy-never").OnClick(func() {
						dismissLegacy()
						m.legacy.Set(nil)
					})
					never.Style(s.FontSize(sz.Meta), s.Height(30), s.Padding(0, 10), s.Radius(8))
					later := ui.Button(func() string { return i18n.T("worktrees.legacy.later") }).
						Key("worktrees-legacy-later").OnClick(func() { m.legacy.Set(nil) })
					later.Style(s.FontSize(sz.Meta), s.Height(30), s.Padding(0, 10), s.Radius(8))
					clean := ui.Button(func() string { return i18n.T("worktrees.legacy.clean") }).
						Key("worktrees-legacy-clean").OnClick(func() { m.legacyCleanup(app, tasks) })
					clean.Disabled(func() bool { return m.busy.Get() })
					clean.Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Height(30), s.Padding(0, 12), s.Radius(8),
						s.BorderWidth(0),
						s.Background(func() s.Color { return app.Palette.Get().Accent }),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
					)
				})
			})
		})
	}, func() {})
}

func body(app *state.App, m *Model) {
	sz := typeScale(app)
	ui.Dynamic(func() {
		projects := m.projects.Get()
		loading := m.loading.Get()
		loadErr := m.loadErr.Get()
		cursor := m.cursor.Get()
		ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(18, 24, 40, 24), s.Gap(12)).Children(func() {
				if loadErr != "" && len(projects) == 0 {
					ui.Column().Style(s.Padding(20), s.Gap(8), s.Align(s.Start)).Children(func() {
						ui.Text(fill(i18n.T("worktrees.loadFailed"), "message", loadErr)).Style(
							s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Warning }),
						)
						retry := ui.Button(func() string { return i18n.T("worktrees.retry") }).Key("worktrees-retry").
							OnClick(func() { m.reload(app) })
						retry.Style(s.FontSize(sz.Meta), s.Height(30), s.Padding(0, 12), s.Radius(8))
					})
					return
				}
				if loading && len(projects) == 0 {
					ui.Text(func() string { return i18n.T("worktrees.loading") }).Style(
						s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					return
				}
				if len(projects) == 0 {
					ui.Text(func() string { return i18n.T("worktrees.noProjects") }).Style(
						s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					return
				}
				index := 0
				for _, project := range projects {
					p := project
					ui.Text(p.Repo).Style(
						s.FontSize(sz.Meta), s.FontWeight(s.Semibold),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
					if len(p.Worktrees) == 0 {
						ui.Text(func() string { return i18n.T("worktrees.noWorktrees") }).Style(
							s.FontSize(sz.Meta), s.Padding(0, 8),
							s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
						continue
					}
					for _, row := range p.Worktrees {
						r := row
						idx := index
						index++
						rowView(app, m, r, p.Repo, idx == cursor)
					}
				}
			})
		})
	})
}

func rowName(row Row) string {
	if row.Branch != "" {
		return row.Branch
	}
	return row.Path
}

func rowView(app *state.App, m *Model, row Row, repo string, selected bool) {
	sz := typeScale(app)
	ui.Dynamic(func() {
		name := row.Branch
		if name == "" {
			name = i18n.T("worktrees.row.detached")
		}
		rowEl := ui.Column().Key("worktrees-row:"+row.Path).Label(rowName(row)).
			OnClick(func() {
				rows := m.flatten()
				for i, r := range rows {
					if r.Path == row.Path {
						m.cursor.Set(i)
						break
					}
				}
			}).Style(
			s.Width(s.Fill), s.Padding(10, 12), s.Gap(4), s.Radius(10),
			s.Background(func() s.Color {
				if selected {
					return app.Palette.Get().Menu
				}
				return app.Palette.Get().Surface
			}),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		)
		rowEl.Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				ui.Text(name).Style(
					s.Font("monospace"), s.FontSize(sz.Body), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if row.RoveManaged {
					chip(app, i18n.T("worktrees.badge.roveManaged"), "muted")
				}
				if row.Dirty != nil && *row.Dirty {
					chip(app, i18n.T("worktrees.badge.dirty"), "warning")
				} else if row.Dirty == nil {
					chip(app, i18n.T("worktrees.badge.dirtyUnknown"), "muted")
				}
				if row.BranchOnRemote != nil {
					if *row.BranchOnRemote {
						chip(app, i18n.T("worktrees.badge.remoteOn"), "success")
					} else {
						chip(app, i18n.T("worktrees.badge.remoteOff"), "warning")
					}
				} else {
					chip(app, i18n.T("worktrees.badge.remoteUnknown"), "muted")
				}
				if row.VerdictReason != "" && row.VerdictReason != "dirty" && row.VerdictReason != "fresh" {
					key := "worktrees.verdict." + row.VerdictReason
					label := i18n.T(key)
					if label == key {
						label = row.VerdictReason
					}
					tone := "accent"
					if row.Verdict == "merged" {
						tone = "success"
					} else if row.Verdict == "stale" {
						tone = "warning"
					}
					chip(app, label, tone)
				}
				ui.Box().Style(s.Grow(1))
				if row.TaskID != "" {
					land := ui.Button(func() string { return i18n.T("worktrees.land.button") }).
						Key("worktrees-land:" + row.Path).Label(func() string {
						return i18n.T("worktrees.land.button") + " " + rowName(row)
					}).OnClick(func() { requestLand(app, m, row) })
					land.Disabled(func() bool { return m.busy.Get() })
					land.Style(s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Height(26), s.Padding(0, 10), s.Radius(7))
				}
				if row.Path != repo {
					del := ui.Button(func() string { return i18n.T("worktrees.delete.button") }).
						Key("worktrees-delete:" + row.Path).Label(func() string {
						return i18n.T("worktrees.delete.button") + " " + rowName(row)
					}).OnClick(func() { m.requestDelete(row) })
					del.Disabled(func() bool { return m.busy.Get() })
					del.Style(s.FontSize(sz.Meta), s.Height(26), s.Padding(0, 10), s.Radius(7))
				}
			})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(row.Path).Style(
					s.Font("monospace"), s.FontSize(sz.Meta), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				if row.CreatedAtMs > 0 {
					ui.Text(fill(i18n.T("worktrees.row.created"), "ago", i18n.Ago(row.CreatedAtMs))).Style(
						s.FontSize(sz.Meta), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				}
			})
		})
	})
}

func chip(app *state.App, label, tone string) ui.Element {
	sz := typeScale(app)
	return ui.Text(label).Style(
		s.FontSize(sz.Meta), s.Padding(1, 8), s.Radius(999), s.NoShrink(true),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			switch tone {
			case "warning":
				return p.Warning.Alpha(0.14)
			case "success":
				return p.Success.Alpha(0.14)
			case "accent":
				return p.AccentSoft
			}
			return p.Inset
		}),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			switch tone {
			case "warning":
				return p.Warning
			case "success":
				return p.Success
			case "accent":
				return p.Accent
			}
			return p.Muted
		}),
	)
}
