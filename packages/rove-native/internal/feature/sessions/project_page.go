package sessions

import (
	"fmt"
	"maps"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/listparts"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func projectView(app *state.App, r *feature.Registry) {
	ctx := ui.Current()
	p := projectPageFor(app)
	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
	a := newActions(app, ctx, ui.NewSignalFunc(map[string]bool{}, maps.Equal))
	data := ui.NewMemoFunc(func() projectData { return p.data(app) }, nil)
	current := ui.NewMemo(func() string {
		d := data.Get()
		if len(d.rows) == 0 {
			return ""
		}
		return d.rows[d.at(p.cursor.Get())].ID
	})
	ui.Watch(p.query.Get, func(_, _ string) { p.cursor.Set(0) })
	said := convsearch.For(app, "sessions")
	ui.Watch(func() string {
		if p.picking.Get() {
			return "\x00" + p.repo.Get()
		}
		return p.query.Get() + "\x00" + p.repo.Get()
	}, func(now, _ string) {
		text, scope, _ := strings.Cut(now, "\x00")
		said.Run(text, scope)
	})
	ui.OnCleanup(func() { app.Post(said.Reset) })
	listed := func() map[string]bool {
		payload, repo := app.Payload.Get(), p.repo.Get()
		ids := map[string]bool{}
		for _, list := range [][]state.Task{payload.Tasks, payload.Archived} {
			for _, t := range list {
				if !t.Routine && !t.Deleting && (repo == "" || !ungroupedTask(t) && repoKey(t.Repo) == repoKey(repo)) {
					ids[t.ID] = true
				}
			}
		}
		return ids
	}
	hasSaid := func() bool {
		_, shown := listedSaid(said.State.Get(), listed())
		return shown
	}

	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(24, 24, 16, 24), s.Align(s.Center),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.MaxWidth(1216)).Children(func() {
			ui.Text(func() string { return i18n.T("sessions.title") }).Role(ui.RoleHeading).Level(1).Style(
				s.FontSize(sz.Display), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return data.Get().label }).Tooltip(p.repo.Get).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.SingleLine(true), s.PaddingTop(4),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			projectToolbar(app, ctx, a, p, data, sz)
			ui.Show(p.picking.Get, func() {
				ui.Text(func() string { return i18n.T("sessions.archiveNote") }).Style(
					s.FontSize(sz.Meta), s.PaddingBottom(8), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}, func() {})
			ui.Show(func() bool { return data.Get().pending }, func() {
				projectPending(app)
			}, func() {})
			ui.Show(func() bool { d := data.Get(); return !d.pending && len(d.rows) == 0 && !hasSaid() }, func() {
				ui.Text(func() string {
					switch {
					case data.Get().searching:
						return i18n.T("sessions.searchNone")
					case p.archived.Get():
						return i18n.T("sessions.emptyArchived")
					}
					return i18n.T("sessions.emptyActive")
				}).Style(
					s.FontSize(sz.Body), s.Width(s.Fill), s.TextAlign(s.Center), s.Padding(40, 0), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}, func() {})
			ui.Show(func() bool { return len(data.Get().rows) > 0 }, func() {
				list := ui.List(func() []projectRow { return data.Get().rows }, func(r projectRow) string { return r.ID },
					func(r projectRow, _ ui.ListRow) { projectSession(app, ctx, a, p, r, current, sz) },
				).EstimatedRowHeight(56).Label(func() string { return i18n.T("sessions.listLabel") }).
					Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
				ui.Watch(p.cursor.Get, func(at, _ int) { list.ScrollTo(data.Peek().at(at), 0) })
			}, func() {})
			ui.Show(hasSaid, func() {
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(280), s.Shrink(1)).Children(func() {
					ui.DynamicOn(func() string { return fmt.Sprint(said.State.Get()) }, func(string) {
						if st, shown := listedSaid(said.State.Peek(), listed()); shown {
							projectSaid(app, r, st, p.repo.Peek() != "")
						}
					})
				})
			}, func() {})
		})
	})
	renameDialog(a)
	projectKeys(app, ctx, a, p, data)
}

func projectKeys(app *state.App, ctx *ui.Context, a *actions, p *projectPage, data *ui.Memo[projectData]) {
	key := func(mods ui.Modifiers, k ui.Key, fn func()) {
		ui.Shortcut(mods, k, func() {
			if app.PaletteOpen.Peek() || app.HelpOpen.Peek() || a.renameOpen.Peek() {
				return
			}
			if ctx.FocusTakesText() {
				if k == ui.KeyTab {
					ctx.Blur()
				}
				return
			}
			fn()
		})
	}
	step := func(by int) func() {
		return func() {
			d := data.Peek()
			p.cursor.Set(d.at(d.at(p.cursor.Peek()) + by))
		}
	}
	key(0, ui.KeyJ, step(1))
	key(0, ui.KeyDown, step(1))
	key(0, ui.KeyK, step(-1))
	key(0, ui.KeyUp, step(-1))
	key(0, ui.KeyTab, func() { p.cycle(data.Peek().repos, 1) })
	key(ui.Shift, ui.KeyTab, func() { p.cycle(data.Peek().repos, -1) })
	key(0, ui.KeyEscape, func() {
		if p.picking.Peek() {
			p.pick(false)
			return
		}
		app.Page.Set("")
	})
	key(0, ui.KeyA, func() {
		if !data.Peek().searching {
			p.show(!p.archived.Peek())
		}
	})
	key(0, ui.KeyEnter, func() {
		if d := data.Peek(); len(d.rows) > 0 {
			p.choose(app, d.rows[d.at(p.cursor.Peek())])
		}
	})
}

func projectToolbar(app *state.App, ctx *ui.Context, a *actions, p *projectPage, data *ui.Memo[projectData], sz theme.TypeScale) {
	ui.Row().Style(
		s.Width(s.Fill), s.NoShrink(true), s.MarginTop(12), s.MarginBottom(12), s.PaddingBottom(12), s.Gap(8),
		s.Align(s.Center), s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Show(func() bool { return !data.Get().searching }, func() {
			ui.Row().Role(ui.RoleTabList).Style(
				s.Height(32), s.Padding(2), s.Gap(2), s.Radius(8), s.Align(s.Center),
				s.Background(func() s.Color { return app.Palette.Get().Inset }),
			).Children(func() {
				projectTab(app, p, false, sz, func() string {
					return i18n.T("sessions.active") + " " + strconv.Itoa(data.Get().active)
				})
				projectTab(app, p, true, sz, func() string {
					d := data.Get()
					if d.unlisted {
						return i18n.T("sessions.archived")
					}
					return i18n.T("sessions.archived") + " " + strconv.Itoa(d.archived)
				})
			})
		}, func() {})
		ui.Box().Style(s.Grow(1))
		ui.Box().Style(s.Width(240)).Children(func() {
			listparts.SearchField(app, p.query, "project-search",
				func() string { return i18n.T("sessions.searchLabel") },
				func() string { return i18n.T("sessions.search") },
				func() string { return i18n.T("sessions.searchClear") },
				nil, func() bool {
					ctx.Blur()
					return true
				})
		})
		ui.Show(func() bool { return data.Get().searching || !p.archived.Get() }, func() {
			projectSelectButtons(app, a, p, sz)
		}, func() {})
	})
}

func projectTab(app *state.App, p *projectPage, archived bool, sz theme.TypeScale, label func() string) {
	active := func() bool { return p.archived.Get() == archived }
	key := "project-tab:active"
	if archived {
		key = "project-tab:archived"
	}
	ui.Row().Style(
		s.Height(28), s.Padding(0, 12), s.Radius(6), s.Align(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if active() {
				return app.Palette.Get().Paper
			}
			return s.Transparent
		}),
	).OnClick(func() { p.show(archived) }).Key(key).Role(ui.RoleTab).Selected(active).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(sz.Meta), s.SingleLine(true),
			s.TextColor(func() s.Color {
				if active() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Subtle
			}),
		)
	})
}

func projectPending(app *state.App) {
	ui.Column().Style(s.Width(s.Fill)).Label(func() string { return i18n.T("sessions.loading") }).Children(func() {
		for i := range 6 {
			ui.Row().Style(s.Width(s.Fill), s.Height(44), s.Align(s.Center)).Children(func() {
				ui.Box().Style(
					s.Height(12), s.Width(s.Percent([]float32{60, 40, 50}[i%3])), s.Radius(8),
					s.Background(func() s.Color { return app.Palette.Get().Hover }),
				)
			})
		}
	})
}

func projectSession(app *state.App, ctx *ui.Context, a *actions, p *projectPage, r projectRow, current *ui.Memo[string], sz theme.TypeScale) {
	hovered := ui.NewSignal(false)
	muted := func() s.Color { return app.Palette.Get().Muted }
	ui.Column().Style(
		s.Width(s.Fill), s.Padding(8), s.Gap(2), s.Radius(8), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			switch {
			case current.Get() == r.ID:
				return app.Palette.Get().Menu
			case hovered.Get():
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(func() { p.choose(app, r) }).
		ContextMenu(taskMenu(app, a, Item{ID: r.ID})).
		Key("project-session:" + r.ID).Role(ui.RoleButton).Label(r.Name).
		Description(func() string { return statusLabel(r.Look) }).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Show(func() bool { return p.picking.Get() && !r.Archived }, func() {
				projectCheckbox(app, p, r.ID)
			}, func() {})
			ui.Text(r.Name).Style(
				s.FontSize(sz.Body), s.LineHeight(theme.BodyLineHeight), s.FontWeight(s.Medium),
				s.SingleLine(true), s.Grow(1), s.MinWidth(0),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if r.At > 0 {
				ui.Text(kit.Age(float64(time.Now().UnixMilli())-float64(r.At))).Style(
					s.FontSize(sz.Meta), s.SingleLine(true), s.NoShrink(true), s.TextColor(muted),
				)
			}
			switch {
			case r.Archived:
				unarchiveButton(app, ctx, r)
			case r.Bot && r.Unread:
				ui.Box().Style(
					s.Width(8), s.Height(8), s.Radius(4), s.NoShrink(true),
					s.Background(func() s.Color { return app.Palette.Get().Error }),
				).Label(func() string { return i18n.T("sessions.unread") })
			case !r.Bot:
				statusDots(app, ctx, func() Look { return r.Look }, func() float64 { return r.Since }, 11, 3, 1)
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
			fixed := func(text string) {
				if text != "" {
					ui.Text(text).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.NoShrink(true), s.TextColor(muted))
				}
			}
			if r.Tagged {
				fixed(i18n.Peek("sessions.archived"))
			}
			fixed(r.Machine)
			fixed(r.Workspace)
			if r.Branch != "" {
				ui.Text(r.Branch).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
					s.TextColor(muted),
				)
			}
		})
	})
}

func unarchiveButton(app *state.App, ctx *ui.Context, r projectRow) {
	hovered := ui.NewSignal(false)
	busy := ui.NewSignal(false)
	label := func() string { return i18n.T("sessions.menuUnarchive") }
	ui.ButtonBase().Style(
		s.Width(20), s.Height(20), s.Radius(999), s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center),
		s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Inset
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).Disabled(func() bool { return r.Locked || busy.Get() }).OnClick(func() {
		busy.Set(true)
		Unarchive(app, ctx, r.ID, func() { busy.Set(false) })
	}).Key("project-unarchive:" + r.ID).Label(label).Tooltip(label).Children(func() {
		icons.Icon("archive-off").Style(
			s.Width(14), s.Height(14),
			s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Subtle
			}),
		)
	})
}
