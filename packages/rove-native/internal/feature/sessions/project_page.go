package sessions

import (
	"context"
	"fmt"
	"log"
	"maps"
	"sort"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/convsearch"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

var (
	projectMu   sync.Mutex
	projectRepo = map[*state.App]string{}
)

func OpenProject(app *state.App, repo string) {
	projectMu.Lock()
	projectRepo[app] = repo
	projectMu.Unlock()
	app.Page.Set("sessions")
}

func projectOf(app *state.App) string {
	projectMu.Lock()
	defer projectMu.Unlock()
	return projectRepo[app]
}

func projectStamp(t state.Task) int64 {
	raw := t.UpdatedAt
	if raw == "" {
		raw = t.CreatedAt
	}
	if raw == "" {
		return 0
	}
	if ts, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return ts.UnixMilli()
	}
	if ts, err := time.Parse(time.RFC3339, raw); err == nil {
		return ts.UnixMilli()
	}
	return 0
}

func projectAge(stamp int64) string {
	if stamp <= 0 {
		return ""
	}
	ms := time.Now().UnixMilli() - stamp
	if ms < 0 {
		ms = 0
	}
	minutes := ms / 60000
	hours := minutes / 60
	days := hours / 24
	var n int64
	var unit byte
	switch {
	case minutes < 1:
		n, unit = ms/1000, 's'
	case hours < 1:
		n, unit = minutes, 'm'
	case days < 1:
		n, unit = hours, 'h'
	default:
		n, unit = days, 'd'
	}
	switch unit {
	case 's':
		return itoa(n) + "s"
	case 'm':
		return itoa(n) + "m"
	case 'h':
		return itoa(n) + "h"
	default:
		return itoa(n) + "d"
	}
}

func itoa(n int64) string {
	if n == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}

func projectMatches(t state.Task, needle string) bool {
	if needle == "" {
		return true
	}
	for _, field := range []string{t.Name(), t.Branch, t.Repo} {
		if strings.Contains(strings.ToLower(field), needle) {
			return true
		}
	}
	return false
}

func taskLookOf(t state.Task) Look {
	if t.RowStatus == nil {
		return LookIdle
	}
	switch t.RowStatus.Kind {
	case "busy", "running":
		return LookWorking
	case "needs-input":
		return LookWaiting
	case "attention":
		if t.RowStatus.Reason == "rate_limited" && t.RowStatus.AutoResumes {
			return LookPaused
		}
		return LookError
	case "unseen":
		return LookDone
	default:
		return LookIdle
	}
}

func projectView(app *state.App, r *feature.Registry) {
	repo := func() string { return projectOf(app) }
	ctx := ui.Current()
	tab := ui.NewSignal("active")
	query := ui.NewSignal("")
	picked := ui.NewSignal(false)
	chosen := ui.NewSignalFunc(map[string]bool{}, maps.Equal)
	busy := ui.NewSignal(false)
	said := convsearch.For(app, "sessions")
	ui.Watch(func() string {
		if picked.Get() {
			return "\x00" + repo()
		}
		return query.Get() + "\x00" + repo()
	}, func(now, _ string) {
		text, scope, _ := strings.Cut(now, "\x00")
		said.Run(text, scope)
	})
	ui.OnCleanup(func() { app.Post(said.Reset) })
	sz := sessionType(app)

	collect := func(kind string, needle string) []state.Task {
		cur := repo()
		p := app.Payload.Get()
		source := p.Tasks
		if kind == "archived" {
			source = p.Archived
		}
		out := make([]state.Task, 0, len(source))
		for _, t := range source {
			if t.Routine || t.Deleting {
				continue
			}
			if kind == "active" && t.Archived {
				continue
			}
			if kind == "archived" && !t.Archived {
				continue
			}
			if cur != "" && t.Repo != cur {
				continue
			}
			if !projectMatches(t, needle) {
				continue
			}
			out = append(out, t)
		}
		sort.SliceStable(out, func(i, j int) bool {
			return projectStamp(out[i]) > projectStamp(out[j])
		})
		return out
	}

	selectedIDs := func() []string {
		ids := make([]string, 0, len(chosen.Get()))
		for id := range chosen.Get() {
			ids = append(ids, id)
		}
		sort.Strings(ids)
		return ids
	}

	archive := func(ids []string, archived bool) {
		if len(ids) == 0 || busy.Peek() {
			return
		}
		busy.Set(true)
		go func() {
			for _, id := range ids {
				c, cancel := context.WithTimeout(context.Background(), 30*time.Second)
				var out struct{}
				err := app.Client.Request(c, "task.archive", map[string]any{"taskId": id, "archived": archived}, &out)
				cancel()
				if err != nil {
					log.Printf("[rove-native] task.archive %s: %v", id, err)
				}
			}
			app.Post(func() {
				busy.Set(false)
				chosen.Set(map[string]bool{})
				picked.Set(false)
				app.RefreshTasks()
			})
		}()
	}

	ui.Column().Style(
		s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Padding(24, 24, 16, 24), s.Gap(12),
		s.Background(func() s.Color { return app.Palette.Get().Paper }),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Start)).Children(func() {
			ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
				ui.Text(func() string { return i18n.T("sessions.title") }).Role(ui.RoleHeading).Level(1).Style(
					s.FontSize(sz.Display()), s.FontWeight(s.Semibold), s.LineHeight(1.25), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				note := repo()
				if note == "" {
					note = i18n.Peek("sessions.allProjects")
				} else {
					note = repoLabel(note)
				}
				ui.Text(note).Style(
					s.FontSize(sz.Body()), s.LineHeight(1.4), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
			ui.Show(func() bool { return picked.Get() && len(chosen.Get()) > 0 }, func() {
				hovered := ui.NewSignal(false)
				ids := selectedIDs()
				label := i18n.Peek("sessions.menuArchive") + " " + itoa(int64(len(ids)))
				ui.Box().Style(
					s.Height(32), s.Padding(0, 12), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer), s.NoShrink(true),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if hovered.Get() {
							return p.Accent.Mix(p.Ink, 0.15)
						}
						if busy.Get() {
							return p.Muted
						}
						return p.Accent
					}),
				).OnHover(hovered.Set).OnClick(func() { archive(ids, true) }).
					Key("project-archive").Role(ui.RoleButton).Label(label).Children(func() {
					ui.Text(label).Style(
						s.FontSize(sz.Body()), s.FontWeight(s.Medium), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
					)
				})
			}, func() {})
		})

		ui.Show(func() bool { return app.Loaded.Get() }, func() {
			q := func() string { return strings.ToLower(strings.TrimSpace(query.Get())) }
			activeFound := func() int { return len(collect("active", q())) }
			archivedFound := func() int { return len(collect("archived", q())) }

			ui.Row().Style(
				s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.PaddingBottom(12),
				s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Children(func() {
				ui.Row().Style(
					s.Height(32), s.Radius(8), s.Padding(2), s.Gap(2), s.Align(s.Center),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).Children(func() {
					for _, def := range []struct {
						id    string
						label func() string
					}{
						{"active", func() string { return i18n.Peek("sessions.active") + " " + itoa(int64(activeFound())) }},
						{"archived", func() string { return i18n.Peek("sessions.archived") + " " + itoa(int64(archivedFound())) }},
					} {
						tabDef := def
						active := func() bool { return tab.Get() == tabDef.id }
						hovered := ui.NewSignal(false)
						ui.Box().Style(
							s.Height(26), s.Padding(0, 10), s.Radius(6), s.Align(s.Center), s.Justify(s.Center),
							s.Cursor(s.CursorPointer),
							s.Background(func() s.Color {
								p := app.Palette.Get()
								if active() {
									return p.Menu
								}
								if hovered.Get() {
									return p.Hover
								}
								return s.Transparent
							}),
						).OnHover(hovered.Set).OnClick(func() {
							tab.Set(tabDef.id)
							chosen.Set(map[string]bool{})
						}).Key("project-tab:" + tabDef.id).Role(ui.RoleButton).Label(tabDef.label).Children(func() {
							ui.Text(tabDef.label).Style(
								s.FontSize(sz.Body()), s.SingleLine(true),
								s.TextColor(func() s.Color {
									p := app.Palette.Get()
									if active() {
										return p.Ink
									}
									return p.Muted
								}),
							)
						})
					}
				})
				ui.Box().Style(s.Grow(1))
				ui.Row().Style(
					s.Width(240), s.Height(32), s.Padding(0, 8), s.Gap(6), s.Align(s.Center), s.Radius(8),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).Children(func() {
					icons.Icon("search").Style(s.Width(14), s.Height(14), s.NoShrink(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					input := ui.TextInput(query)
					input.Placeholder(func() string { return i18n.T("sessions.archiveSearch") }).
						Style(
							s.Width(s.Fill), s.Height(28), s.Padding(0), s.BorderWidth(0),
							s.Background(s.Transparent), s.FontSize(sz.Body()), s.LineHeight(1.3),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							s.PlaceholderColor(func() s.Color { return app.Palette.Get().Subtle }),
						)
					input.Key("project-search").Label(func() string { return i18n.T("sessions.archiveSearch") })
				})
				hovered := ui.NewSignal(false)
				pickLabel := func() string {
					if picked.Get() {
						return i18n.T("sessions.cancel")
					}
					return i18n.T("sessions.select")
				}
				ui.Row().Style(
					s.Height(32), s.Padding(0, 12), s.Gap(6), s.Radius(8), s.Align(s.Center), s.Justify(s.Center),
					s.Cursor(s.CursorPointer),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.Background(func() s.Color {
						p := app.Palette.Get()
						if hovered.Get() {
							return p.Hover
						}
						return s.Transparent
					}),
				).OnHover(hovered.Set).OnClick(func() {
					next := !picked.Peek()
					picked.Set(next)
					if !next {
						chosen.Set(map[string]bool{})
					}
				}).Key("project-pick").Role(ui.RoleButton).Label(pickLabel).Children(func() {
					if !picked.Get() {
						icons.Icon("check").Style(s.Width(14), s.Height(14), s.NoShrink(true), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
					}
					ui.Text(pickLabel).Style(
						s.FontSize(sz.Body()), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				})
			})

			ui.Show(func() bool { return picked.Get() }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(func() string { return i18n.T("sessions.archiveNote") }).Style(
						s.FontSize(sz.Meta()), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {})

			rows := func() []state.Task {
				curTab := tab.Get()
				needle := q()
				if needle != "" {
					all := append(collect("active", needle), collect("archived", needle)...)
					sort.SliceStable(all, func(i, j int) bool { return projectStamp(all[i]) > projectStamp(all[j]) })
					return all
				}
				return collect(curTab, "")
			}

			ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				listed := func() map[string]bool {
					ids := map[string]bool{}
					for _, t := range append(collect("active", ""), collect("archived", "")...) {
						ids[t.ID] = true
					}
					return ids
				}
				hasSaid := func() bool {
					_, shown := listedSaid(said.State.Get(), listed())
					return shown
				}
				ui.Show(func() bool { return len(rows()) > 0 || hasSaid() }, func() {
					ui.ScrollView().Scrollbars(false).Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
						ui.Column().Style(s.Width(s.Fill), s.MaxWidth(760), s.Gap(2)).Children(func() {
							for _, task := range rows() {
								it := task
								hovered := ui.NewSignal(false)
								checked := func() bool { return picked.Get() && chosen.Get()[it.ID] }
								ui.Column().Style(
									s.Width(s.Fill), s.Padding(8, 8), s.Gap(2), s.Radius(8), s.Cursor(s.CursorPointer),
									s.Background(func() s.Color {
										pal := app.Palette.Get()
										if checked() {
											return pal.Menu
										}
										if hovered.Get() {
											return pal.Hover
										}
										return s.Transparent
									}),
								).OnHover(hovered.Set).OnClick(func() {
									if picked.Peek() {
										chosen.Update(func(m map[string]bool) map[string]bool {
											next := maps.Clone(m)
											if next == nil {
												next = map[string]bool{}
											}
											if next[it.ID] {
												delete(next, it.ID)
											} else {
												next[it.ID] = true
											}
											return next
										})
										return
									}
									if it.Archived {
										archive([]string{it.ID}, false)
										return
									}
									app.Select(it.ID)
								}).Key("project-session:" + it.ID).Role(ui.RoleButton).Label(func() string { return it.Name() }).Children(func() {
									ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
										if picked.Get() {
											ui.Box().Style(
												s.Width(16), s.Height(16), s.Radius(4), s.NoShrink(true),
												s.Align(s.Center), s.Justify(s.Center),
												s.BorderWidth(1),
												s.BorderColor(func() s.Color {
													p := app.Palette.Get()
													if checked() {
														return p.Accent
													}
													return p.LineActive
												}),
												s.Background(func() s.Color {
													if checked() {
														return app.Palette.Get().Accent
													}
													return s.Transparent
												}),
											).Children(func() {
												if checked() {
													icons.Icon("check").Style(s.Width(11), s.Height(11), s.TextColor(func() s.Color { return app.Palette.Get().Paper }))
												}
											})
										}
										ui.Text(func() string { return it.Name() }).Style(
											s.FontSize(sz.Body()), s.FontWeight(s.Medium), s.SingleLine(true), s.Grow(1), s.MinWidth(0),
											s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
										)
										age := projectAge(projectStamp(it))
										if age != "" {
											ui.Text(age).Style(
												s.FontSize(sz.Meta()), s.SingleLine(true), s.NoShrink(true),
												s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
											)
										}
										if !it.Archived {
											statusDots(app, ctx, func() Look { return taskLookOf(it) }, func() float64 {
												if it.RowStatus != nil {
													return it.RowStatus.Since
												}
												return 0
											}, 11, 3, 1)
										}
									})
									ui.Row().Style(
										s.Width(s.Fill), s.Gap(8), s.Align(s.Center),
										s.PaddingLeft(func() float32 {
											if picked.Get() {
												return 24
											}
											return 0
										}),
									).Children(func() {
										if repo() == "" {
											if ws := repoLabel(it.Repo); ws != "" {
												ui.Text(ws).Style(
													s.FontSize(sz.Meta()), s.SingleLine(true), s.NoShrink(true),
													s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
												)
											}
										}
										if it.Branch != "" {
											ui.Text(it.Branch).Style(
												s.Font("monospace"), s.FontSize(sz.Meta()), s.SingleLine(true), s.Shrink(1), s.MinWidth(0),
												s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
											)
										}
									})
								})
							}
							ui.DynamicOn(func() string { return fmt.Sprint(said.State.Get()) }, func(string) {
								if st, shown := listedSaid(said.State.Peek(), listed()); shown {
									projectSaid(app, r, st, repo() != "")
								}
							})
						})
					})
				}, func() {
					empty := "sessions.emptyActive"
					if strings.TrimSpace(query.Get()) != "" {
						empty = "sessions.emptyMatch"
					} else if tab.Get() == "archived" {
						empty = "sessions.emptyArchived"
					}
					ui.Text(func() string { return i18n.T(empty) }).Style(
						s.FontSize(sz.Body()), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
			})
		}, func() {
			ui.Text(func() string { return i18n.T("sessions.projectEmpty") }).Style(
				s.FontSize(sz.Body()), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	})
}
