package update

import (
	"strconv"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func Register(r *feature.Registry) {
	r.AddPage(feature.Page{
		ID:    "update",
		Title: func() string { return i18n.Peek("update.pageTitle") },
		Icon:  "refresh",
		View:  ViewUpdate,
	})
	r.AddPage(feature.Page{
		ID:    "whats-new",
		Title: func() string { return i18n.Peek("update.whatsNew.title") },
		Icon:  "star",
		View:  ViewWhatsNew,
	})
	r.AddCommand(feature.Command{
		ID:       "update.open",
		Title:    func() string { return i18n.Peek("update.pageTitle") },
		Keywords: "update upgrade release notes 更新 升级 版本",
		Run:      func(app *state.App) { app.Page.Set("update") },
	})
	r.AddCommand(feature.Command{
		ID:       "whats-new.open",
		Title:    func() string { return i18n.Peek("update.whatsNew.title") },
		Keywords: "whats new release notes 更新内容 新版本",
		Run:      func(app *state.App) { modelFor(app).openWhatsNew(app) },
	})
}

func typeScale(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func ViewUpdate(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	m.ensure(app)
	ui.Shortcut(0, ui.KeyU, func() { m.runUpdate(app) })
	ui.Shortcut(0, ui.KeyR, func() { m.openRelease() })
	ui.Shortcut(0, ui.KeyQ, func() { app.Page.Set("") })
	ui.Shortcut(0, ui.KeyEscape, func() { app.Page.Set("") })
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill),
			s.Background(app.Palette.Get().Paper),
		).Children(func() {
			updateHeader(app)
			updateBody(app, m)
			updateActions(app, m)
		})
	})
}

func updateHeader(app *state.App) {
	sz := typeScale(app)
	ui.Row().Style(
		s.Width(s.Fill), s.Height(54), s.Padding(0, 24), s.Gap(12), s.Align(s.Center),
		s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Text(func() string { return i18n.T("update.pageTitle") }).Style(
			s.FontSize(sz.Display), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		ui.Box().Style(s.Grow(1))
		ui.Text(func() string { return i18n.T("update.whatsNew.keys") }).Style(
			s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}

func updateBody(app *state.App, m *Model) {
	sz := typeScale(app)
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.MaxWidth(880), s.Padding(18, 24, 24, 24), s.Gap(10), s.Align(s.Start),
		).Children(func() {
			ui.Dynamic(func() {
				p := app.Palette.Get()
				checked := m.checked.Get()
				checking := m.checking.Get()
				failed := m.checkErr.Get()
				current := m.current.Get()
				info := m.info.Get()
				notes := m.notes.Get()
				st := m.status.Get()
				notice := m.notice.Get()
				latest := current
				hasUpdate := false
				if info != nil {
					latest = info.Latest
					hasUpdate = info.HasUpdate
				}
				if latest == "" && info != nil {
					latest = info.Current
				}
				version := "v" + current
				if info != nil && info.Source != nil {
					version = strings.Join([]string{"v" + current, i18n.T("update.sourceBuild"), strings.TrimSpace(*info.Source)}, " · ")
				}
				ui.Text(func() string {
					latestText := "…"
					if checking {
						latestText = "…"
					} else if failed || (checked && info == nil) {
						latestText = "–"
					} else if checked {
						latestText = "v" + latest
					}
					return i18n.T("update.current") + "  " + version + "\n" +
						i18n.T("update.latest") + "  " + latestText
				}).Style(
					s.Font("monospace"), s.FontSize(sz.Body), s.LineHeight(1.5),
					s.TextColor(func() s.Color { return p.Ink }),
				)
				if checking {
					ui.Text(func() string { return i18n.T("update.loadingNotes") }).Style(
						s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Muted }),
					)
				}
				if checked && (failed || info == nil) {
					ui.Text(func() string { return i18n.T("update.latestUnknown") }).Style(
						s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Warning }),
					)
				}
				if checked && info != nil && !hasUpdate {
					label := i18n.T("update.upToDate")
					if info.Source != nil {
						label = i18n.T("update.sourceNote")
					}
					ui.Text(label).Style(
						s.FontSize(sz.Body), s.TextColor(func() s.Color {
							if info.Source != nil {
								return p.Muted
							}
							return p.Success
						}),
					)
				}
				if notice != "" {
					ui.Text(notice).Style(
						s.Font("monospace"), s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Muted }),
					)
				}
				if st.Has {
					installed := st.Code != nil && *st.Code == 0
					step := installStep(st.Output)
					if st.Running {
						ui.Row().Style(s.Width(s.Percent(45)), s.Gap(4)).Children(func() {
							for i := 0; i < 3; i++ {
								idx := i
								ui.Box().Style(
									s.Grow(1), s.Height(4), s.Radius(999),
									s.Background(func() s.Color {
										if idx <= step {
											return app.Palette.Get().Accent
										}
										return app.Palette.Get().Line
									}),
								)
							}
						})
						ui.Text(stepText(step)).Style(
							s.Font("monospace"), s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Muted }),
						)
					} else if installed {
						label := fill(i18n.T("update.webInstalled"), "latest", latest)
						if m.restarting.Get() {
							label = i18n.T("update.webRestarting")
						}
						ui.Text(label).Style(
							s.Font("monospace"), s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Success }),
						)
					} else {
						code := 1
						if st.Code != nil {
							code = *st.Code
						}
						ui.Text(fill(i18n.T("update.updateFailed"), "code", strconv.Itoa(code))).Style(
							s.Font("monospace"), s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Error }),
						)
					}
					if st.Output != "" {
						ui.Text(fill(i18n.T("update.webRunning"), "command", st.Command)).Style(
							s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Muted }),
						)
						ui.Text(st.Output).Style(
							s.Font("monospace"), s.FontSize(sz.Meta), s.LineHeight(1.45), s.Wrap(true),
							s.Padding(8), s.Radius(6), s.Background(func() s.Color { return p.Inset }),
							s.TextColor(func() s.Color { return p.Ink }),
						)
					}
				}
				if checked && hasUpdate {
					ui.Text(fill(i18n.T("update.changesSectionHeader"), "from", current, "to", latest)).Style(
						s.Font("monospace"), s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Muted }),
					)
				}
				if checked && len(notes) == 0 {
					ui.Text(func() string { return i18n.T("update.notesUnavailable") }).Style(
						s.FontSize(sz.Meta), s.TextColor(func() s.Color { return p.Muted }),
					)
				}
				for _, note := range notes {
					n := note
					ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
						ui.Text("v" + n.Version).Style(
							s.Font("monospace"), s.FontSize(sz.Body), s.FontWeight(s.Semibold),
							s.TextColor(func() s.Color { return p.Ink }),
						)
						ui.Text(n.Body).Style(
							s.FontSize(sz.Body), s.LineHeight(1.55), s.Wrap(true),
							s.TextColor(func() s.Color { return p.Muted }),
						)
					})
				}
			})
		})
	})
}

func stepText(step int) string {
	key := "update.webStep1"
	switch step {
	case 1:
		key = "update.webStep2"
	case 2:
		key = "update.webStep3"
	}
	return fill(i18n.Peek("update.webStep"), "n", strconv.Itoa(step+1), "label", i18n.Peek(key))
}

func installStep(output string) int {
	if strings.Contains(output, "✓ ") {
		return 2
	}
	if strings.Contains(output, "Updating ") {
		return 1
	}
	return 0
}

func updateActions(app *state.App, m *Model) {
	sz := typeScale(app)
	ui.Dynamic(func() {
		p := app.Palette.Get()
		st := m.status.Get()
		checked := m.checked.Get()
		info := m.info.Get()
		hasUpdate := info != nil && info.HasUpdate
		latest := ""
		if info != nil {
			latest = info.Latest
		}
		installed := st.Code != nil && *st.Code == 0
		canUpdate := checked && hasUpdate && !st.Running && !installed
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(12, 24), s.Gap(8), s.Align(s.Center),
			s.BorderWidth(1, 0, 0, 0), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
		).Children(func() {
			open := ui.Button(func() string { return i18n.T("update.actions.openRelease") }).
				Key("update-open-release").OnClick(func() { m.openRelease() })
			open.Style(buttonStyle(app, false))
			ui.Box().Style(s.Grow(1))
			if checked && info == nil {
				retry := ui.Button(func() string { return i18n.T("update.retry") }).
					Key("update-retry").OnClick(func() { m.check(app) })
				retry.Disabled(func() bool { return m.checking.Get() })
				retry.Style(buttonStyle(app, false))
			}
			if installed {
				restart := ui.Button(func() string { return i18n.T("update.webRestart") }).
					Key("update-restart").OnClick(func() { m.restart(app) })
				restart.Disabled(func() bool { return m.restarting.Get() })
				restart.Style(buttonStyle(app, true))
			}
			if canUpdate {
				update := ui.Button(func() string {
					if latest == "" {
						return i18n.T("update.actions.updateNow")
					}
					return fill(i18n.T("update.actions.updateNow"), "version", latest)
				}).Key("update-run").OnClick(func() { m.runUpdate(app) })
				update.Disabled(func() bool { return m.busy.Get() })
				update.Style(buttonStyle(app, true))
			}
			closeBtn := ui.Button(func() string { return i18n.T("update.actions.close") }).
				Key("update-close").OnClick(func() { app.Page.Set("") })
			closeBtn.Style(buttonStyle(app, false))
		})
		_ = p
		_ = sz
	})
}

func buttonStyle(app *state.App, primary bool) s.Attr {
	sz := typeScale(app)
	if primary {
		return s.Of(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.Height(32), s.Padding(0, 14), s.Radius(8),
			s.BorderWidth(0),
			s.Background(func() s.Color { return app.Palette.Get().Accent }),
			s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
		)
	}
	return s.Of(
		s.FontSize(sz.Meta), s.Height(32), s.Padding(0, 12), s.Radius(8),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Surface }),
		s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
	)
}

func ViewWhatsNew(app *state.App, _ *feature.Registry) {
	m := modelFor(app)
	if c := ui.Current(); c != nil {
		m.ctx = c
		app.Attach(c)
	}
	ui.Shortcut(0, ui.KeyQ, func() { m.dismissWhatsNew(app) })
	ui.Shortcut(0, ui.KeyEscape, func() { m.dismissWhatsNew(app) })
	ui.Dynamic(func() {
		_ = app.Palette.Get()
		sz := typeScale(app)
		st := m.whatsNew.Get()
		ui.Column().Style(
			s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Height(s.Fill), s.Padding(24), s.Gap(12),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
		).Children(func() {
			ui.Text(func() string { return i18n.T("update.whatsNew.title") }).Style(
				s.FontSize(sz.Display), s.FontWeight(s.Semibold),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			if st.Active && st.From != "" && st.To != "" {
				ui.Text(fill(i18n.T("update.whatsNew.upgraded"), "from", st.From, "to", st.To)).Style(
					s.FontSize(sz.Body), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			}
			ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Column().Style(s.Width(s.Fill), s.MaxWidth(820), s.Gap(10), s.Align(s.Start)).Children(func() {
					if !st.Active || !st.Loaded {
						ui.Text(func() string { return i18n.T("update.loadingNotes") }).Style(
							s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					} else if st.Failed || st.Notes == nil {
						ui.Text(func() string { return i18n.T("update.whatsNew.notesUnavailable") }).Style(
							s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					} else {
						ui.Text("v" + st.Notes.Version).Style(
							s.Font("monospace"), s.FontSize(sz.Body), s.FontWeight(s.Semibold),
							s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						)
						ui.Text(st.Notes.Body).Style(
							s.FontSize(sz.Body), s.LineHeight(1.55), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
					}
				})
			})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text(func() string { return i18n.T("update.whatsNew.keys") }).Style(
					s.Font("monospace"), s.FontSize(sz.Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Box().Style(s.Grow(1))
				open := ui.Button(func() string { return i18n.T("update.whatsNew.openRelease") }).
					Key("whats-new-release").OnClick(func() {
					url := ""
					if st.Notes != nil && st.Notes.URL != "" {
						url = st.Notes.URL
					} else if st.To != "" {
						url = releaseURL(st.To)
					}
					if url == "" {
						return
					}
					_ = mygo.Shell.OpenExternal(url)
				})
				open.Style(buttonStyle(app, false))
				cont := ui.Button(func() string { return i18n.T("update.whatsNew.continue") }).
					Key("whats-new-continue").OnClick(func() { m.dismissWhatsNew(app) })
				cont.Style(buttonStyle(app, true))
			})
		})
	})
}
